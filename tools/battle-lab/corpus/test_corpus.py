import hashlib
import json
from pathlib import Path
import tempfile
import unittest

import duckdb
import fetch
import partition
import tournament


def log(a,b):
    return (f"|player|p1|P|avatar|{a}\n|player|p2|Q|avatar|{b}\n|rated|ladder\n"
            "|c|P|not for research\n|start\n|turn|1\n|win|Q")


class Corpus(unittest.TestCase):
    def test_pair_rating(self):
        self.assertEqual(partition.ratings(log(2002,2021)),[2002,2021])
        self.assertEqual(partition.ratings(log('',1234)),[None,1234])
        self.assertEqual(partition.ratings(log('2000xx','')),[None,None])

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
                             ('gen3uubl-101','gen3uubl','gen3uubl',1,log(2000,1999),'2000')])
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
                db.read_parquet(str(root/'gen1ou/metamon/raw/sample.parquet')).create_view('source_part')
                self.assertEqual(db.sql("SELECT count(*) FROM source_part WHERE formatid='MISSING'").fetchone()[0],1)
            finally:
                db.close()


if __name__=='__main__':
    unittest.main()
