"""Partition raw replays, preserve original logs and build per-format rating indices."""
import argparse
from contextlib import contextmanager
import csv
import hashlib
import json
import os
from pathlib import Path
import re

import duckdb
import ijson

from fetch import assets, verify
from protocol import completed, RATED, TURN, RESULT

SPL = Path(__file__).with_name("spl-xvii.txt")
FORMAT = re.compile(r'gen[1-9][a-z0-9]+')
PLAYER = r'(?:^|\n)\|player\|p{}\|[^|\r\n]*\|[^|\r\n]*\|([0-9]{{3,4}})(?:\||\r?\n|$)'
PATTERNS = [re.compile(PLAYER.format(i)) for i in (1, 2)]


def ratings(log):
    opening = log.split('\n|turn|', 1)[0]
    result = [p.search(opening) for p in PATTERNS]
    return [int(m[1]) if m else None for m in result]


@contextmanager
def shard(source, asset):
    # One sequential read avoids thousands of tiny remote filesystem calls.
    # Keep at most one input shard (<= 200 MB) in anonymous memory at once.
    if not hasattr(os, 'memfd_create') or not Path('/proc/self/fd').is_dir():
        verify(source, asset)
        yield str(source)
        return
    with os.fdopen(os.memfd_create('parquet-part'), 'wb') as stream, source.open('rb') as f:
        sha = hashlib.sha256()
        while block := f.read(4194304):
            sha.update(block)
            stream.write(block)
        stream.flush()
        if stream.tell() != asset['bytes'] or sha.hexdigest() != asset['sha256']:
            raise ValueError('Source mismatch: ' + str(source))
        yield '/proc/self/fd/' + str(stream.fileno())


def ensure_format(fmt):
    if not isinstance(fmt, str) or not FORMAT.fullmatch(fmt):
        raise ValueError(f'Cannot confirm format ID: {fmt!r}')
    return fmt


def resolve_groups(conn):
    # Some historical rows literally contain 'MISSING'. Require agreement
    # between the replay ID and the separate format field. Only the derived
    # index gets the recovered key. Preserve all original columns verbatim.
    conn.execute("""CREATE OR REPLACE TEMP VIEW part AS
        SELECT *, CASE
          WHEN formatid='MISSING' AND
            regexp_extract(id,'(?:^|-)(gen[1-9][a-z0-9]+)-[0-9]+',1) =
            regexp_replace(lower(format),'[^a-z0-9]','','g')
          THEN regexp_replace(lower(format),'[^a-z0-9]','','g')
          ELSE formatid END AS bucket FROM source_part""")


def table(conn):
    conn.execute("""CREATE OR REPLACE TEMP TABLE matches (
        formatid VARCHAR, id VARCHAR, file VARCHAR, uploadtime BIGINT,
        p1_rating INTEGER, p2_rating INTEGER, rated BOOLEAN,
        finished BOOLEAN, sheets BOOLEAN)""")


def raw(conn, root, plan):
    table(conn)
    files, total = {}, 0
    for asset in sorted(plan, key=lambda a: a['name'], reverse=True):
        source = root / asset['path']
        name = source.name
        with shard(source, asset) as src:
            conn.read_parquet(src).create_view("source_part", replace=True)
            resolve_groups(conn)
            groups = conn.sql("SELECT bucket, count(*), countif(formatid='MISSING') FROM part GROUP BY 1 ORDER BY 1").fetchall()
            for fmt, count, recovered in groups:
                ensure_format(fmt)
                out = root / fmt / 'metamon' / 'raw' / name
                out.parent.mkdir(parents=True, exist_ok=True)
                if len(groups) == 1:
                    if not out.exists():
                        try:
                            os.link(source, out)
                        except OSError:
                            import shutil
                            shutil.copyfile(source, out)
                    if not out.samefile(source):
                        verify(out, asset)
                    digest = asset['sha256']
                else:
                    temp = out.with_suffix('.tmp')
                    # DuckDB binds the COPY destination before the subquery.
                    rows = conn.execute('COPY (SELECT * EXCLUDE(bucket) FROM part WHERE bucket=$2) TO $1 '
                                        '(FORMAT PARQUET, COMPRESSION ZSTD)', [str(temp), fmt]).fetchone()[0]
                    if rows != count:
                        raise ValueError(f"Split count mismatch for {fmt}: {rows} vs {count}")
                    # Compare multisets, including multiplicity and every original
                    # column. Hash the long log field first so a mixed shard fits in RAM.
                    with temp.open('rb') as f:
                        digest = hashlib.file_digest(f, 'sha256').hexdigest()
                    conn.read_parquet(str(temp)).create_view('copy_part', replace=True)
                    if conn.execute("""WITH original AS (
                            SELECT * EXCLUDE(bucket) REPLACE (sha256(log) AS log) FROM part WHERE bucket=?
                        ), saved AS (
                            SELECT * REPLACE (sha256(log) AS log) FROM copy_part
                        ) SELECT count(*) FROM (
                            (SELECT * FROM original EXCEPT ALL SELECT * FROM saved)
                            UNION ALL
                            (SELECT * FROM saved EXCEPT ALL SELECT * FROM original)
                        )""", [fmt]).fetchone()[0]:
                        raise ValueError('Partition lost or changed rows')
                    temp.replace(out)
                files.setdefault(fmt, []).append(dict(file=name, rows=count, recovered=recovered, sha256=digest))
                total += count
            conn.execute(r"""INSERT INTO matches WITH records AS (
                SELECT *, split_part(log,chr(10)||'|turn|',1) AS opening,
                    strpos(log,chr(10)||'|turn|') AS first_turn FROM part)
                SELECT bucket, id, ?, uploadtime,
                try_cast(regexp_extract(opening,?,1) AS INTEGER),try_cast(regexp_extract(opening,?,1) AS INTEGER),
                regexp_matches(opening,?) OR coalesce(try_cast(rating AS INTEGER) > 0, false),
                regexp_matches(log,?) AND regexp_matches(substr(log,first_turn+1),?),
                contains(opening,chr(10)||'|showteam|p1|') AND contains(opening,chr(10)||'|showteam|p2|')
                FROM records""", [name, PLAYER.format(1), PLAYER.format(2), RATED.pattern, TURN.pattern, RESULT.pattern])
            print("partitioned", name, groups, flush=True)
    if total != conn.sql("SELECT count(*) FROM matches").fetchone()[0]:
        raise ValueError("Manifest count mismatch")
    publish(conn, root, files, 'metamon')


def vgc(conn, root, plan):
    for asset in plan:
        table(conn)
        path = root / asset['path']
        fmt = ensure_format(path.parent.parent.name)
        digest = verify(path, asset)
        temp = path.with_suffix('.stats.tmp')
        count = 0
        with path.open('rb') as f, temp.open('w', encoding='utf-8', newline='') as out:
            writer = csv.writer(out)
            for key, (date, log) in ijson.kvitems(f, ''):
                if not re.fullmatch(r'(?:[a-z0-9]+-)?' + fmt + r'-[0-9]+', key):
                    raise ValueError('Unexpected record in ' + fmt + ': ' + key[:55])
                opening = log.split('\n|turn|', 1)[0]
                sheets = '\n|showteam|p1|' in opening and '\n|showteam|p2|' in opening
                writer.writerow((fmt, key, path.name, int(date), *ratings(opening),
                                 bool(RATED.search(opening)), completed(log), sheets))
                count += 1
        if count:
            conn.execute("COPY matches FROM ? (FORMAT CSV, HEADER FALSE)", [str(temp)])
        if count != conn.sql('SELECT count(*) FROM matches').fetchone()[0]:
            raise ValueError("VGC index count mismatch")
        publish(conn, root, {fmt: [dict(file=path.name, rows=count, sha256=digest)]}, 'vgc')
        temp.unlink()
        print('indexed', fmt, count, flush=True)


def publish(conn, root, files, provider):
    # Use the lower of the two *displayed* ratings, never the replay's summary
    # score. Ill-defined scores, missing results and tiny samples don't qualify.
    conn.execute("""CREATE OR REPLACE TEMP VIEW scored AS
        SELECT *, CASE WHEN rated AND finished AND p1_rating>0 AND p2_rating>0
            THEN least(p1_rating,p2_rating) END AS min_rating
        FROM matches""")
    for fmt, assets_for_format in sorted(files.items()):
        path = root / fmt / provider
        result = conn.execute("""SELECT count(*) AS games, count(DISTINCT id) AS unique_games,
            count(*) FILTER (WHERE finished) AS finished, count(*) FILTER (WHERE sheets) AS both_sheets,
            count(min_rating) AS both_rated, count(*) FILTER (WHERE min_rating>=1800) AS both_1800,
            CASE WHEN count(min_rating)>=100 THEN quantile_disc(min_rating,0.90) END AS p90,
            count(*) FILTER (WHERE id IN (SELECT id FROM spl)) AS spl_overlap
            FROM scored WHERE formatid=?""", [fmt])
        info = dict(zip([d[0] for d in result.description], result.fetchone()))
        info['recovered_formats'] = sum(f.get('recovered',0) for f in assets_for_format)
        if info['games'] != sum(f['rows'] for f in assets_for_format):
            raise ValueError('Invalid per-format counts')
        conn.execute("""CREATE OR REPLACE TEMP TABLE subset AS
            SELECT *, coalesce(min_rating >= ?,false) AS high_pair,
              id IN (SELECT id FROM spl) AS spl_xvii
            FROM scored WHERE formatid=?""", [info['p90'], fmt])
        info['high_pair'] = conn.sql("SELECT count(*) FROM subset WHERE high_pair").fetchone()[0]
        index = path / 'matches.parquet'
        temp = index.with_suffix('.tmp')
        rows = conn.execute("COPY subset TO ? (FORMAT PARQUET, COMPRESSION ZSTD)", [str(temp)]).fetchone()[0]
        if rows != info['games']:
            raise ValueError("Export row count mismatch")
        temp.replace(index)
        info.update(formatid=fmt, provider=provider, files=assets_for_format)
        write_json(path / 'summary.json', info)
        print(fmt, info['games'], 'both rated', info['both_rated'], 'candidates', info['high_pair'], flush=True)


def write_json(p, obj):
    temp = p.with_suffix('.tmp')
    temp.write_text(json.dumps(obj, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    temp.replace(p)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--root', type=Path, default=Path('pokemon_data'))
    p.add_argument('--only', choices=['metamon', 'vgc'])
    args = p.parse_args()
    root = args.root.resolve()
    db = duckdb.connect(config={'threads': 2, 'memory_limit': '2200MB',
                                'temp_directory': str(root / '_staging' / ('db-' + (args.only or 'all')))})
    db.execute("SET preserve_insertion_order=false")
    db.execute("CREATE TEMP TABLE spl AS SELECT unnest(?) AS id", [SPL.read_text().splitlines()])
    if args.only != 'vgc':
        raw(db, root, [a for a in assets() if a['path'].endswith('.parquet')])
    if args.only != 'metamon':
        vgc(db, root, [a for a in assets() if '/vgc/' in a['path']])
    db.close()


if __name__ == '__main__':
    main()
