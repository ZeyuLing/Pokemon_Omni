"""Build a local-only, paginated reader for every high-pair and SPL XVII game."""
import argparse
from base64 import b64encode
from collections import Counter
import gzip
from hashlib import sha256
import json
from pathlib import Path
import re

import duckdb
import ijson

from partition import ensure_format, ratings, shard, write_json
from tournament import ID
from turns import turns

KEY = re.compile('[a-z0-9-]{1,112}')
PAGE_SIZE = 768
HEADER = """<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self' file:; style-src 'self' file:; base-uri 'none'; form-action 'none'">
<meta name="referrer" content="no-referrer">
<title>OMNI · 对局复盘</title><link rel="stylesheet" href="{prefix}_sources/reader.css"></head>
<body><main id="main" aria-label="本地对局资料"><p>正在打开本地资料…</p></main>
<script id="payload" type="application/octet-stream">"""
FOOTER = """</script><script src="{prefix}_sources/reader.js"></script></body></html>
"""


def page(path, payload, index=False):
    """Only base64 enters HTML. Even a malicious replay cannot inject markup."""
    prefix = '../' if index else '../../'
    text = json.dumps(payload, ensure_ascii=False, separators=(',', ':')).encode()
    packed = b64encode(gzip.compress(text, compresslevel=3, mtime=0)).decode('ascii')
    saved = (HEADER.format(prefix=prefix) + packed + FOOTER.format(prefix=prefix)).encode()
    temp = path.with_suffix('.tmp')
    temp.write_bytes(saved)
    temp.replace(path)
    return [path.name, len(saved), sha256(saved).hexdigest()]


def ranked(db, path, provider, summary):
    db.read_parquet(str(path/'matches.parquet')).create_view('games', replace=True)
    db.execute("""CREATE OR REPLACE TEMP TABLE chosen AS
        SELECT id, file, uploadtime, p1_rating, p2_rating FROM games
        WHERE high_pair AND finished AND rated AND least(p1_rating, p2_rating)>=?""", [summary['p90']])
    total, unique = db.sql('SELECT count(*),count(distinct id) FROM chosen').fetchone()
    if total != summary['high_pair'] or total != unique:
        raise ValueError('Invalid high-pair index')
    if not total:
        return
    for part in sorted(summary['files'], key=lambda f:f['file']):
        filename = part['file']
        if Path(filename).name != filename:
            raise ValueError('Bad partition name')
        if provider == 'metamon':
            raw = path/'raw'/filename
            with shard(raw, {**part, 'bytes': raw.stat().st_size}) as src:
                db.read_parquet(src).create_view('raw', replace=True)
                cursor = db.execute("""SELECT p.id,p.uploadtime,p.p1_rating,p.p2_rating,r.log
                    FROM raw r JOIN chosen p ON r.id=p.id WHERE p.file=?""", [filename])
                while batch := cursor.fetchmany(100):
                    yield from batch
        else:
            needed = {r[0]:r[1:] for r in db.execute(
                'SELECT id,uploadtime,p1_rating,p2_rating FROM chosen WHERE file=?', [filename]).fetchall()}
            with (path/filename).open('rb') as f:
                stream = HashedStream(f)
                for key, (date, log) in ijson.kvitems(stream, ''):
                    if key in needed:
                        stamp, a, b = needed.pop(key)
                        if int(date) != stamp:
                            raise ValueError('VGC date mismatch')
                        yield key, stamp, a, b, log
                if stream.digest.hexdigest() != part['sha256'] or needed:
                    raise ValueError('VGC file or selection changed')


class HashedStream:
    def __init__(self, stream):
        self.stream = stream
        self.digest = sha256()

    def read(self, size=-1):
        block = self.stream.read(size)
        self.digest.update(block)
        return block


def build(db, root, fmt, record):
    path = root/ensure_format(fmt)
    output = path/'events'
    output.mkdir(mode=0o700, exist_ok=True)
    provider = next((p for p in ('metamon','vgc') if p in record),None)
    # The pinned Gen 5–8 OU partitions are tournament-only.
    summary = dict(high_pair=0, p90=None)
    candidates = ()
    if provider:
        source = path/provider
        summary = json.loads((source/'summary.json').read_bytes())
        if summary['formatid'] != fmt or summary['high_pair'] != record[provider]['high_pair']:
            raise ValueError('Wrong partition')
        candidates = ranked(db, source, provider, summary)
    league = {}
    if record.get('spl_xvii'):
        with (path/'spl-xvii'/'replays.jsonl').open(encoding='utf-8') as stream:
            for line in stream:
                row = json.loads(line)
                if ID.fullmatch(row['id'])[1] != fmt or row['formatid'] != fmt or row['id'] in league:
                    raise ValueError('Wrong tournament partition')
                league[row['id']] = row
    if len(league) != record.get('spl_xvii', 0):
        raise ValueError('Incomplete league')
    positions, pages, cases, counts = [], [], {}, Counter()

    def flush():
        if not cases:
            return
        pages.append(page(output/f'{len(pages):04}.html', {'format':fmt, 'events':cases}))
        cases.clear()

    def store(key, stamp, p1, p2, log, spl):
        if not KEY.fullmatch(key) or fmt not in key:
            raise ValueError('Unexpected match ID')
        if p1 and ratings(log) != [p1,p2]:
            raise ValueError('Rating mismatch')
        timeline, result = turns(log)
        last = timeline[-1][0]
        cases[key] = [timeline, result]
        positions.append([key,stamp,p1,p2,last,int(spl),len(pages)])
        counts['games'] += 1
        counts['turns'] += len(timeline)-1
        counts['short'] += int(last < 5)
        counts['unresolved'] += int(result == 'end')
        counts['ranked'] += int(bool(p1))
        counts['league'] += int(spl)
        if len(cases) == PAGE_SIZE:
            flush()

    for key, stamp, a, b, log in candidates:
        store(key, stamp, a, b, log, league.pop(key, None) is not None)
    for key, match in sorted(league.items()):
        store(key, match['uploadtime'], None, None, match['log'], True)
    flush()
    if counts['ranked'] != summary['high_pair'] or counts['league'] != record.get('spl_xvii', 0):
        raise ValueError('Reader coverage mismatch')
    if len(set(row[0] for row in positions)) != counts['games']:
        raise ValueError('Duplicate reader record')
    positions.sort(key=lambda x:(-x[5],-min(x[2] or 0,x[3] or 0),-x[1],x[0]))
    index = page(path/'games.html', dict(format=fmt, rows=positions, p90=summary['p90']), index=True)
    report = dict(format=fmt, counts=dict(counts), pages=pages, index=index)
    write_json(output/'manifest.json', report)
    print(fmt, dict(counts), len(pages), 'pages', flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=Path, default=Path('pokemon_data'))
    parser.add_argument('--only', choices=('vgc', 'metamon', 'tournament-only'))
    parser.add_argument('--format')
    args = parser.parse_args()
    root = args.root.resolve()
    catalog = json.loads((root/'index.json').read_bytes())
    db = duckdb.connect(config={'threads':1,'memory_limit':'850MB',
        'temp_directory':str(root/'_staging'/('book-'+(args.only or 'all')))})
    db.execute('SET preserve_insertion_order=true')
    try:
        formats = catalog['formats']
        if args.format:
            formats = {args.format:formats[args.format]}
        for fmt, record in sorted(formats.items(), key=lambda r:-r[1].get('spl_xvii',0)):
            solely_spl = args.only=='tournament-only' and not ({'metamon','vgc'} & record.keys())
            if (not args.only or args.only in record or solely_spl) and (record.get('spl_xvii') or
                    any(record.get(provider,{}).get('high_pair') for provider in ('vgc','metamon'))):
                build(db, root, fmt, record)
    finally:
        db.close()


if __name__ == '__main__':
    main()
