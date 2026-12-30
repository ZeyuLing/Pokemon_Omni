"""Validate the local catalog, emit aggregate statistics only for version control."""
import argparse
from collections import Counter
import json
from pathlib import Path
import duckdb

from fetch import assets, LOCK
from partition import SPL, write_json, ensure_format
from tournament import ID
from protocol import completed


def tournaments(root):
    expected = set(SPL.read_text(encoding='ascii').splitlines())
    seen, counts = set(), Counter()
    for fmt in sorted({ID.fullmatch(k)[1] for k in expected}):
        with (root/fmt/'spl-xvii'/'replays.jsonl').open(encoding='utf-8') as rows:
            for line in rows:
                entry = json.loads(line)
                key = entry['id']
                if key in seen or key not in expected or entry['formatid'] != fmt or ID.fullmatch(key)[1] != fmt:
                    raise ValueError('SPL identity mismatch')
                if any(e in entry['log'] for e in ('|chat|','|c|','|c:|','|request|','|inputlog|')):
                    raise ValueError('Unexpected non-battle event')
                if not entry['finished'] or not completed(entry['log']):
                    raise ValueError('Missing SPL result: '+key)
                seen.add(key)
                counts[fmt] += 1
    if seen != expected:
        raise ValueError(f'Outstanding SPL IDs: {len(expected-seen)}')
    return counts


def link_views(db, path, fmt, view):
    """Join archive keys to recorded IDs, without guessing about unmatched keys."""
    # Some archive members have a decimal prefix before the replay ID.
    # Keep the original key. Accept a stripped key only if it has this format
    # and is a unique ID in that format's raw mirror. Exact IDs take priority.
    rule = '^[0-9]+-((?:[a-z][a-z0-9]*-)?' + ensure_format(fmt) + '-[0-9]+)$'
    db.execute("""CREATE OR REPLACE TEMP TABLE links AS WITH
        tokens AS (SELECT id AS member_id,count(*) AS views FROM pov GROUP BY id),
        ids AS (SELECT id,count(*) AS n FROM games GROUP BY id),
        candidates AS (SELECT member_id,views,CASE WHEN original.id IS NOT NULL
            THEN original.id ELSE regexp_extract(member_id,?,1) END AS candidate
            FROM tokens LEFT JOIN ids original ON original.id=member_id)
        SELECT member_id,views,g.id AS id
        FROM candidates c LEFT JOIN ids g ON c.candidate=g.id AND g.n=1""", [rule])
    original, count, exact, prefixed, missing = db.sql("""SELECT count(*), sum(views),
        coalesce(sum(views) FILTER (WHERE member_id=id),0),
        coalesce(sum(views) FILTER (WHERE member_id<>id),0),
        coalesce(sum(views) FILTER (WHERE id IS NULL),0) FROM links""").fetchone()
    if count != view['views'] or original != view['matches'] or exact+prefixed+missing != count:
        raise ValueError('Reconstructed view count mismatch')
    matched, aliases = db.sql("""SELECT count(*), countif(n>1) FROM (
        SELECT id,count(*) n FROM links WHERE id IS NOT NULL GROUP BY id)""").fetchone()
    temp=path/'view-links.tmp'
    db.execute("COPY links TO ? (FORMAT PARQUET, COMPRESSION ZSTD)", [str(temp)])
    temp.replace(path/'view-links.parquet')
    db.execute('DROP TABLE links')
    return dict(views=count, member_keys=original, two_views=view['two_views'],
                one_view=view['one_view'], extra_views=view['extra_views'],
                exact_views=exact, prefixed_views=prefixed, unlinked_views=missing,
                linked_matches=matched, multi_key_matches=aliases)


def catalog(root, reference):
    receipts = json.loads((root/'_sources'/'receipts.json').read_bytes())
    by_path = {a['path']:a for a in receipts}
    if len(by_path)!=len(receipts) or len(receipts)!=len(list(assets())):
        raise ValueError('Incomplete receipts')
    formats = {}
    for a in assets():
        rel = a['path']
        if not by_path[rel].items() >= a.items() or (root/rel).stat().st_size!=a['bytes']:
            raise ValueError('Incomplete source: ' + rel)
        if rel.startswith('gen'):
            formats.setdefault(ensure_format(rel.split('/')[0]), {})
    for fmt, count in tournaments(root).items():
        formats.setdefault(fmt,{})['spl_xvii'] = count
    # A few raw formats have no reconstructed archive of their own.
    for path in root.glob('gen*/metamon/summary.json'):
        formats.setdefault(ensure_format(path.parent.parent.name), {})
    sources = [{k:s[k] for k in ('dataset','revision','license')} for s in json.loads(LOCK.read_bytes())]
    totals, parts = Counter(), Counter()
    db = duckdb.connect(config={'threads':2,'memory_limit':'1400MB',
                                'temp_directory':str(root/'_staging'/'catalog-sort')})
    for fmt, record in sorted(formats.items()):
        record['live_rules'] = fmt in reference['formats']
        totals['playable_formats'] += int(record['live_rules'])
        for provider in ('metamon','vgc'):
            path = root/fmt/provider
            if not path.is_dir():
                continue
            summary = json.loads((path/'summary.json').read_bytes())
            if (fmt,provider)!=(summary['formatid'],summary['provider']):
                raise ValueError('Provider mismatch')
            for entry in summary['files']:
                source = (path/'raw' if provider=='metamon' else path)/entry['file']
                if not source.is_file():
                    raise ValueError('Missing file '+str(source))
                if provider=='metamon':
                    parts[entry['file']]+=entry['rows']
            db.read_parquet(str(path/'matches.parquet')).create_view('games',replace=True)
            check = db.execute("""SELECT count(*), count(distinct id), countif(high_pair),
                countif(min_rating IS DISTINCT FROM (CASE WHEN finished AND rated AND
                    p1_rating>0 AND p2_rating>0 THEN least(p1_rating,p2_rating) END)),
                countif(spl_xvii),countif(formatid IS DISTINCT FROM ?),count(min_rating),
                count(*) FILTER (WHERE min_rating>=1800),countif(finished),countif(sheets),
                CASE WHEN count(min_rating)>=100 THEN quantile_disc(min_rating,0.90) END,
                countif(high_pair IS DISTINCT FROM coalesce(min_rating>=?,false))
                FROM games""",[fmt,summary['p90']]).fetchone()
            if check!=(summary['games'],summary['unique_games'],summary['high_pair'],0,summary['spl_overlap'],0,
                       summary['both_rated'],summary['both_1800'],summary['finished'],summary['both_sheets'],
                       summary['p90'],0):
                raise ValueError('Rating index mismatch: '+fmt)
            record[provider] = {k:v for k,v in summary.items() if k not in ('provider','files','formatid')}
            totals[provider] += summary['games']
            for field in ('both_rated','both_1800','high_pair','spl_overlap','recovered_formats','finished','both_sheets'):
                totals[field] += summary[field]
            totals['unique_ids'] += db.sql("SELECT count(DISTINCT id) FROM games WHERE NOT spl_xvii").fetchone()[0]
            if provider=='metamon' and fmt+'/metamon/'+fmt+'.tar.gz' in by_path:
                view = json.loads((path/'views.json').read_bytes())
                if view['source_sha256']!=by_path[fmt+'/metamon/'+view['archive']]['sha256']:
                    raise ValueError('View archive mismatch')
                db.read_parquet(str(path/'views.parquet')).create_view('pov',replace=True)
                record['parsed']=link_views(db,path,fmt,view)
                for key,val in record['parsed'].items():
                    totals['parsed_'+key]+=val
        totals['spl_xvii'] += record.get('spl_xvii',0)
        print('checked',fmt,flush=True)
    db.close()
    totals['unique_ids'] += totals['spl_xvii']
    if set(parts)!={Path(p).name for p in by_path if p.endswith('.parquet')} or sum(parts.values())!=2681841:
        raise ValueError('Raw partitions differ from pinned data card')
    totals['formats'] = len(formats)
    totals['source_bytes'] = sum(r['bytes'] for r in receipts)
    totals['source_files'] = len(receipts)
    return dict(schema=1, sources=sources, reference=reference['version'], training_approvals=0,
                totals=dict(totals),formats=dict(sorted(formats.items())))


def readme(result):
    t=result['totals']
    lines = [
        '# 本地对战资料库','',
        f"按 {t['formats']} 个原始赛制 ID 存放。已核对 {t['source_files']} 份源文件，"
        f"含 {t['metamon']:,} 条 Metamon 原始回放、{t['vgc']:,} 条 VGC 日志、{t['spl_xvii']:,} 条 SPL XVII 赛事回放。",
        f"按赛制和比赛 ID 去重后共 {t['unique_ids']:,} 局，SPL 与其他来源重合 {t['spl_overlap']:,} 局。",
        f"原始日志中 {t['both_rated']:,} 局可确认双方开局积分和终局，{t['high_pair']:,} 局进入高分候选，"
        f"{t['both_1800']:,} 局双方均达到 1800 分。{t['playable_formats']} 个分区有对应的挑战赛制。",
        f"另有 {t['parsed_views']:,} 条重建视角，按同赛制原始编号关联到 {t['parsed_linked_matches']:,} 场已有比赛。"
        f"其中 {t['parsed_multi_key_matches']:,} 场有多个归档键。{t['parsed_unlinked_views']:,} 条视角未关联，不将重建视角累加为新比赛。",
        '', '用浏览器打开 [按世代及来源筛选](index.html)。命令行用法见[查询示例和依赖说明](../docs/battle-corpus.md)。',
        '', '每个赛制下的文件用途如下。','',
        '- metamon/raw/ 存分区原始日志，metamon/*.tar.gz 存该赛制的解析包，views.parquet 是包内对战 ID 与视角序号。原日志无明确再利用许可，解析包限 CC BY-NC 4.0。',
        '- vgc/logs_*.json 保留源数据。spl-xvii/replays.jsonl 仅保留公开赛事的战斗事件和来源摘要。',
        '- 两类大数据源都带有 matches.parquet 与 summary.json。高分标记要求已结束的排位赛、开局双方积分均已知，并以较低一方达到该赛制第 90 百分位为界。有效样本不足 100 局时不打标。积分无法认证真人身份。',
        '- index.json 记录各分区统计。_sources/ 保留数据卡、辅助归档和校验清单。_staging/ 是跨赛制源分片，整片归属单一赛制时与对应目录共享文件。不要直接编辑任一副本。',
        '- community/pending/ 只用于私下复盘同意提交的挑战记录。这些来源均不会自动进入训练或公开网页。','',
        '|赛制|原始|重建视角|VGC|SPL XVII|双方有分|较低分门槛|双高分候选|可在挑战页选择|',
        '|---|---:|---:|---:|---:|---:|---:|---:|---|']
    for fmt,v in result['formats'].items():
        a=v.get('metamon',{}); b=v.get('vgc',{}); r=a or b
        cells=[fmt,a.get('games',0),v.get('parsed',{}).get('views',0),b.get('games',0),v.get('spl_xvii',0),
               r.get('both_rated',0),r.get('p90') or '—',r.get('high_pair',0),'是' if v['live_rules'] else '否']
        lines.append('|'+'|'.join(map(str,cells))+'|')
    return '\n'.join(lines)+'\n'


def page(result):
    template=Path(__file__).with_name('index.html').read_text(encoding='utf-8')
    for key in result['formats']:
        ensure_format(key)
    data=json.dumps(result, ensure_ascii=True, separators=(',', ':')).replace('<','\\u003c')
    return template.replace('/* DATA */ null',data)


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root',type=Path,default=Path('pokemon_data'))
    parser.add_argument('--revision',type=Path,default=Path('build/battle-ai/community/revision.json'))
    parser.add_argument('--report',type=Path)
    args=parser.parse_args()
    result=catalog(args.root.resolve(),json.loads(args.revision.read_bytes()))
    write_json(args.root/'index.json',result)
    (args.root/'README.md').write_text(readme(result),encoding='utf-8')
    (args.root/'index.html').write_text(page(result),encoding='utf-8')
    if args.report:
        args.report.parent.mkdir(parents=True,exist_ok=True)
        write_json(args.report,result)
    print(json.dumps(result['totals']))
