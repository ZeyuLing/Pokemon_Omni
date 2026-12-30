"""Read a small sample of ranking metadata or a single public battle locally."""
import argparse
from datetime import datetime, timezone
import json
from pathlib import Path

import duckdb
import ijson

from partition import ensure_format
from tournament import game_only


def date(ts):
    return datetime.fromtimestamp(int(ts), timezone.utc).date().isoformat()


def match_log(db, folder, provider, filename, key):
    if Path(filename).name != filename:
        raise ValueError('Invalid source file')
    if provider=='metamon':
        db.read_parquet(str(folder/'raw'/filename)).create_view('raw')
        return db.execute("SELECT log FROM raw WHERE id=? LIMIT 1",[key]).fetchone()[0]
    with (folder/filename).open('rb') as f:
        for ref, (_,log) in ijson.kvitems(f,''):
            if ref==key:
                return log
    raise ValueError('Missing source row')


def query(args):
    folder = args.root / ensure_format(args.format)
    if args.spl:
        if args.min_rating is not None:
            raise ValueError('Tournament games do not require a ladder rating')
        with (folder/'spl-xvii'/'replays.jsonl').open(encoding='utf-8') as games:
            found=0
            for line in games:
                row=json.loads(line)
                if args.id and row['id']!=args.id:
                    continue
                print(row['id'],date(row['uploadtime']),'SPL XVII')
                if args.id:
                    print(row['log'])
                found+=1
                if found==args.limit:
                    break
            return found
    db=duckdb.connect(config={'threads':2,'memory_limit':'768MB',
                              'temp_directory':str(args.root/'_staging'/'query')})
    try:
        total=0
        for provider in ['metamon','vgc']:
            index=folder/provider/'matches.parquet'
            if not index.is_file():
                continue
            db.read_parquet(str(index)).create_view('pool',replace=True)
            if args.id:
                where,params='id=?',[args.id]
            elif args.min_rating is not None:
                where,params='min_rating>=?',[args.min_rating]
            else:
                where,params='high_pair',[]
            rows=db.execute("""SELECT id,file,uploadtime,p1_rating,p2_rating
                    FROM pool WHERE """+where+"""
                    ORDER BY min_rating DESC NULLS LAST, uploadtime DESC, id LIMIT ?""",
                    params+[args.limit-total]).fetchall()
            for key, filename, ts, p1, p2 in rows:
                print(key,date(ts),p1,p2,provider)
                if args.id:
                    print(game_only(match_log(db,folder/provider,provider,filename,key)))
                total+=1
                if total==args.limit:
                    return total
        return total
    finally:
        db.close()


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root',type=Path,default=Path('pokemon_data'))
    parser.add_argument('--format',required=True)
    parser.add_argument('--spl',action='store_true',help='Use the separate SPL XVII competition records')
    parser.add_argument('--limit',type=int,default=10)
    mode=parser.add_mutually_exclusive_group()
    mode.add_argument('--id',help='Display a single local game with chat omitted')
    mode.add_argument('--min-rating',type=int,help='Minimum required for each player, overrides the 90th percentile')
    args=parser.parse_args()
    if args.limit<1 or args.limit>1000:
        parser.error('Choose a limit in 1..1000')
    if not query(args):
        print('No matching local games.')
