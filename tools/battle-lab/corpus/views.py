"""List complete Metamon POV archives without creating millions of tiny files."""
import argparse
import json
import os
from pathlib import Path
import re
import subprocess

import duckdb

from fetch import assets
from partition import write_json


def scan(db, root, asset):
    archive = root / asset['path']
    folder = archive.parent
    fmt = folder.parent.name
    meta, index = folder / 'views.json', folder / 'views.parquet'
    if archive.stat().st_size != asset['bytes']:
        raise ValueError('Not a complete archive')
    if meta.exists() and index.exists():
        old = json.loads(meta.read_bytes())
        if old.get('source_sha256') == asset['sha256'] and old.get('index_bytes') == index.stat().st_size:
            print('cached', fmt, old['views'], flush=True)
            return
    listing = folder / 'members.tmp'
    ordinal = 0
    # Do not unpack paths from an external archive. GNU tar handles PAX headers
    # and checks gzip integrity. Persist only battle IDs and ordinal positions.
    with listing.open('wb',buffering=1048576) as out, subprocess.Popen(
        ['tar','-tzf',str(archive)], stdout=subprocess.PIPE, bufsize=1048576,
        env={**os.environ,'LC_ALL':'C'}) as tar:
        for entry in tar.stdout:
            name = entry.rstrip(b'\n')
            if name.endswith(b'/'):
                continue
            if not name.endswith(b'.json.lz4'):
                raise ValueError('Unknown archive member type in ' + fmt)
            token = name.rsplit(b'/',1)[-1].split(b'_',1)[0]
            if not re.fullmatch(rb'[A-Za-z0-9-]+',token):
                raise ValueError('Unexpected match identifier in ' + fmt)
            ordinal += 1
            out.write(token+b','+str(ordinal).encode('ascii')+b'\n')
        if tar.wait()!=0 or not ordinal:
            raise ValueError('Failed to list ' + fmt)
    db.execute("CREATE OR REPLACE TEMP TABLE pov(id VARCHAR, ordinal INTEGER)")
    db.execute("COPY pov FROM ? (FORMAT CSV, HEADER FALSE)",[str(listing)])
    count, matches, pairs, single, other = db.sql("""SELECT sum(n),count(*),countif(n=2),countif(n=1),countif(n>2)
        FROM (SELECT id,count(*) AS n FROM pov GROUP BY id)""").fetchone()
    if count!=ordinal:
        raise ValueError("POV count mismatch")
    temp = index.with_suffix('.tmp')
    db.execute("COPY pov TO ? (FORMAT PARQUET, COMPRESSION ZSTD)", [str(temp)])
    temp.replace(index)
    write_json(meta, dict(formatid=fmt,views=count,matches=matches,two_views=pairs,one_view=single,
                          extra_views=other,archive=archive.name,source_sha256=asset['sha256'],
                          index_bytes=index.stat().st_size))
    listing.unlink()
    print('verified',fmt,count,'views',matches,'IDs',flush=True)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--root', type=Path, default=Path('pokemon_data'))
    p.add_argument('--skip-incomplete',action='store_true')
    args = p.parse_args()
    root = args.root.resolve()
    db = duckdb.connect(config={'threads':2,'memory_limit':'1400MB',
                                 'temp_directory':str(root/'_staging'/'view-sort')})
    for asset in sorted(assets(),key=lambda a:a['bytes']):
        if not asset['path'].startswith('gen') or not asset['path'].endswith('.tar.gz'):
            continue
        if args.skip_incomplete and not (root/asset['path']).is_file():
            continue
        scan(db,root,asset)
    db.close()


if __name__=='__main__':
    main()
