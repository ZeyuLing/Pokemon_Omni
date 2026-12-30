import hashlib
import json
from pathlib import Path
import tempfile
import unittest

import duckdb
import fetch
import partition
import tournament
import protocol
from catalog import link_views
from turns import turns
from book import build, page
from reader import read_html, verify


def log(a,b):
    return (f"|player|p1|P|avatar|{a}\n|player|p2|Q|avatar|{b}\n|rated|ladder\n"
            "|c|P|not for research\n|start\n|turn|1\n|win|Q")


class Corpus(unittest.TestCase):
    def test_member_aliases(self):
        db=duckdb.connect()
        try:
            db.execute("""CREATE TABLE games AS SELECT unnest(
                ['gen4ou-1','smogtours-gen4ou-2','gen4ou-3','gen4ou-3','19-gen4ou-1']) id""")
            db.execute("""CREATE TABLE pov AS SELECT unnest(['gen4ou-1','gen4ou-1',
                '23-gen4ou-1','19-gen4ou-1','3-smogtours-gen4ou-2','01-gen4ou-3','1-gen9ou-1','gen4ou-5']) id""")
            view=dict(matches=7,views=8,two_views=1,one_view=6,extra_views=0)
            with tempfile.TemporaryDirectory() as d:
                stats=link_views(db,Path(d),'gen4ou',view)
                self.assertEqual([stats[k] for k in ('exact_views','prefixed_views','unlinked_views',
                                 'linked_matches','multi_key_matches')],[3,2,3,3,1])
                db.read_parquet(str(Path(d)/'view-links.parquet')).create_view('mappings')
                linked=dict(db.sql('SELECT member_id,id FROM mappings').fetchall())
                self.assertEqual(linked['19-gen4ou-1'],'19-gen4ou-1')
                self.assertEqual(linked['23-gen4ou-1'],'gen4ou-1')
                self.assertEqual(linked['3-smogtours-gen4ou-2'],'smogtours-gen4ou-2')
                self.assertIsNone(linked['1-gen9ou-1'])
                self.assertIsNone(linked['01-gen4ou-3'])
        finally:
            db.close()

    def test_observed_events_only(self):
        logtext=('\n|player|p1|PRIVATE A|1\n|player|p2|PRIVATE B|2\n'
                 '|c|PRIVATE A|hidden\n|poke|p1|Blissey|\n|start\n'
                 '|switch|p1a: PRIVATE|Gengar, L50, F|100/100\n|turn|1\n'
                 '|request|{"secret":"unrevealed"}\n|move|p1a: PRIVATE|Shadow Ball|p2b: PRIVATE\n'
                 '|-damage|p2b: PRIVATE|19/100 tox|[from] item: PRIVATE\n'
                 '|-miss|p1a: PRIVATE|p2a: PRIVATE\n|win|PRIVATE A\n|turn|2')
        steps,result=turns(logtext)
        self.assertEqual(result,'p1')
        self.assertEqual(steps,[[0,[['p1a','switch','Gengar','100/100']]],
            [1,[['p1a','move','Shadow Ball','p2b'],['p2b','-damage','19/100 tox'],['p1a','-miss','']]]])
        self.assertEqual(turns('|turn|1\n|tie')[1],'tie')
        self.assertEqual(turns('|turn|1\n|win|unknown')[1],'end')
        with self.assertRaises(ValueError):
            turns('|turn|1\n|tier|OU\n|c|A||win|A')

    def test_local_page_integrity(self):
        record={'events':{'key':'</script><b>untrusted</b>'}}
        with tempfile.TemporaryDirectory() as d:
            path=Path(d)/'0000.html'
            entry=page(path,record)
            self.assertNotIn('untrusted',path.read_text(encoding='utf-8'))
            self.assertEqual(read_html(path,entry),record)
            path.write_bytes(path.read_bytes()[:-1])
            with self.assertRaises(ValueError):
                read_html(path,entry)

    def test_tournament_only(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d)
            path=root/'gen5ou'/'spl-xvii'
            path.mkdir(parents=True)
            record={'spl_xvii':1}
            row=dict(id='smogtours-gen5ou-123456',formatid='gen5ou',uploadtime=1777777777,log=log(1300,1350))
            (path/'replays.jsonl').write_text(json.dumps(row)+'\n',encoding='utf-8')
            build(None,root,'gen5ou',record)
            result=verify(root,'gen5ou',record)
            self.assertEqual([result[k] for k in ('ranked','league','games','short','turns')],[0,1,1,1,1])
            with self.assertRaises(ValueError):
                verify(root,'gen5ou',{'spl_xvii':2})

    def test_pair_rating(self):
        self.assertEqual(partition.ratings(log(2002,2021)),[2002,2021])
        self.assertEqual(partition.ratings(log('',1234)),[None,1234])
        self.assertEqual(partition.ratings(log('2000xx','')),[None,None])
        self.assertEqual(partition.ratings(log('',1870)+'\n|player|p1|P|avatar|1999'),[None,1870])

    def test_results_are_battle_events(self):
        incomplete='|tier|[Gen 9] OU\n|start\n|turn|1\n|c|person||win|Player'
        self.assertFalse(protocol.completed(incomplete))
        self.assertFalse(protocol.completed('|win|Player\n|turn|1'))
        for event in ['|win|Player','|tie','|tie|']:
            self.assertTrue(protocol.completed(incomplete+'\n'+event+'\r\n'))

    def test_archive_paths_and_limits(self):
        plan=list(fetch.assets())
        self.assertEqual(len(plan),len({a['path'] for a in plan}))
        self.assertTrue(all(not Path(a['path']).is_absolute() and '..' not in Path(a['path']).parts for a in plan))
        self.assertEqual(sum(a['bytes'] for a in plan),41647501949)
        self.assertEqual(sum('/vgc/' in a['path'] for a in plan),22)
        self.assertEqual(len(set(partition.SPL.read_text().splitlines())),650)

    def test_spl_public_only(self):
        key='smogtours-gen9ou-900666'
        row={'id':key,'formatid':'gen9ou','log':log(1720,1800),'private':0,'uploadtime':12345}
        self.assertNotIn('not for research',tournament.parse(key,json.dumps(row).encode())['log'])
        for bad in [{'password':'pw'},{'private':1},{'formatid':'gen1ou'},{'id':'other'}]:
            with self.assertRaises(ValueError):
                tournament.parse(key,json.dumps({**row,**bad}).encode())

    def test_partition_recovery_and_high_pairs(self):
        with tempfile.TemporaryDirectory() as folder:
            root=Path(folder)
            db=duckdb.connect(config={'threads':1})
            try:
                db.execute('CREATE TEMP TABLE sample(id VARCHAR,format VARCHAR,formatid VARCHAR,'
                           'uploadtime BIGINT,log VARCHAR,rating VARCHAR)')
                rows=[('gen1ou-'+str(i),'gen1ou','gen1ou',1,log(i+1200,2000),'2000') for i in range(100)]
                rows.extend([('gen1ou-100','gen1ou','MISSING',1,log('',2050),'2000'),
                             ('gen3uubl-101','gen3uubl','gen3uubl',1,log(2000,1999),'2000'),
                             ('gen3ounotyranitar-102','gen3ounotyranitar','gen3ounotyranitar',1,log('',''),''),
                             ('gen1nu-103','gen1nu','gen1nu',1,'|tier|NU\n'+log(1900,1800).replace('|win|Q','|c|P||win|Q'),'')])
                db.executemany("INSERT INTO sample VALUES (?,?,?,?,?,?)",rows)
                db.execute("CREATE TEMP TABLE spl(id VARCHAR)")
                src=root/'sample.parquet'
                db.execute('COPY sample TO ? (FORMAT PARQUET)',[str(src)])
                asset=dict(name=src.name,path=src.name,bytes=src.stat().st_size,
                           sha256=hashlib.sha256(src.read_bytes()).hexdigest())
                partition.raw(db,root,[asset])
                summary=json.loads((root/'gen1ou/metamon/summary.json').read_bytes())
                self.assertEqual([summary[k] for k in ('games','both_rated','recovered_formats','p90','high_pair')],
                                 [101,100,1,1289,11])
                self.assertEqual(json.loads((root/'gen3uubl/metamon/summary.json').read_bytes())['high_pair'],0)
                unrated=json.loads((root/'gen3ounotyranitar/metamon/summary.json').read_bytes())
                self.assertEqual([unrated[k] for k in ('both_1800','both_rated','high_pair','p90')],[0,0,0,None])
                incomplete=json.loads((root/'gen1nu/metamon/summary.json').read_bytes())
                self.assertEqual([incomplete[k] for k in ('finished','both_rated','both_1800')],[0,0,0])
                db.read_parquet(str(root/'gen1ou/metamon/raw/sample.parquet')).create_view('source_part')
                self.assertEqual(db.sql("SELECT count(*) FROM source_part WHERE formatid='MISSING'").fetchone()[0],1)
            finally:
                db.close()


if __name__=='__main__':
    unittest.main()
