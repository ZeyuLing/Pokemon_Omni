"""Verify the offline turn reader before linking it from the local catalog."""
import argparse
from base64 import b64decode
from collections import Counter
import gzip
from hashlib import sha256
import json
from pathlib import Path

from book import HEADER, FOOTER, KEY, PAGE_SIZE
from catalog import page
from partition import ensure_format, write_json


def read_html(path, entry, index=False):
    prefix = '../' if index else '../../'
    head = HEADER.format(prefix=prefix).encode()
    foot = FOOTER.format(prefix=prefix).encode()
    data = path.read_bytes()
    if [path.name, len(data), sha256(data).hexdigest()] != entry:
        raise ValueError('Reader digest mismatch')
    if not data.startswith(head) or not data.endswith(foot):
        raise ValueError('Incorrect reader shell')
    return json.loads(gzip.decompress(b64decode(data[len(head):-len(foot)], validate=True)))


def verify(root, fmt, record):
    path = root/ensure_format(fmt)
    events = path/'events'
    manifest = json.loads((events/'manifest.json').read_bytes())
    index = read_html(path/'games.html', manifest['index'], True)
    counts = Counter()
    if fmt != manifest['format'] or index['format'] != fmt:
        raise ValueError('Reader for wrong format')
    source = record.get('metamon') or record.get('vgc') or dict(high_pair=0,p90=None)
    if index['p90'] != source['p90']:
        raise ValueError('Rating threshold changed')
    expected = {}
    for key, stamp, one, two, n, league, part in index['rows']:
        if not KEY.fullmatch(key) or key in expected or not stamp or not n:
            raise ValueError('Invalid metadata')
        if one and min(one,two) < index['p90'] or not one and not league:
            raise ValueError('Unqualified candidate')
        expected[key] = (part, n)
        counts['league'] += int(league)
        counts['ranked'] += int(bool(one))
    if counts['league'] != record.get('spl_xvii',0) or counts['ranked'] != source['high_pair']:
        raise ValueError('Missing candidates')
    for i, entry in enumerate(manifest['pages']):
        doc = read_html(events/f'{i:04}.html',entry)
        if doc['format'] != fmt or not 0 < len(doc['events']) <= PAGE_SIZE:
            raise ValueError('Incorrect page')
        for key, (timeline, result) in doc['events'].items():
            part, n = expected.pop(key)
            if (i != part or timeline[-1][0] != n or timeline[0][0] != 0 or
                    result not in ('p1','p2','tie','end')):
                raise ValueError('Mislabeled game')
            counts['games'] += 1
            counts['turns'] += len(timeline)-1
            counts['short'] += int(n<5)
            counts['unresolved'] += int(result=='end')
    if expected or dict(counts) != manifest['counts']:
        raise ValueError('Incomplete reader')
    return dict(counts, pages=len(manifest['pages']),
                bytes=manifest['index'][1]+sum(e[1] for e in manifest['pages']))


def publish(root, report=None):
    catalog = json.loads((root/'index.json').read_bytes())
    summaries = {}
    total = Counter()
    for fmt, record in catalog['formats'].items():
        if not (record.get('spl_xvii') or any(record.get(k,{}).get('high_pair') for k in ('vgc','metamon'))):
            continue
        scores = verify(root,fmt,record)
        summaries[fmt] = record['reader'] = scores
        total.update(scores)
        print('verified',fmt,scores['games'],flush=True)
    for field, expected in [('league','spl_xvii'),('ranked','high_pair')]:
        if total[field] != catalog['totals'][expected]:
            raise ValueError('Incomplete catalog')
    total['formats'] = len(summaries)
    result = dict(totals=dict(total),formats=summaries)
    write_json(root/'_sources'/'reader.json',result)
    for name in ('reader.js','reader.css'):
        temp=root/'_sources'/(name+'.tmp')
        temp.write_bytes(Path(__file__).with_name(name).read_bytes())
        temp.replace(root/'_sources'/name)
    temp=root/'index.tmp'
    temp.write_text(page(catalog),encoding='utf-8')
    temp.replace(root/'index.html')
    if report:
        report.parent.mkdir(parents=True,exist_ok=True)
        write_json(report,result)
    print(json.dumps(result['totals']))


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root',type=Path,default=Path('pokemon_data'))
    parser.add_argument('--report',type=Path)
    args=parser.parse_args()
    publish(args.root.resolve(),args.report)
