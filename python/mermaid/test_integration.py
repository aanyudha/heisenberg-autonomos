import unittest
from unittest.mock import patch
import tempfile
import json
import sys
from pathlib import Path
import numpy as np
import mermaid as m
import worker as w


class IntegrationTests(unittest.TestCase):
    def test_asof_features_exclude_future_open_and_stale(self):
        frames={k:np.array(v) for k,v in m.simulation(2400).items()}
        x,v,n=m.join(frames)
        self.assertTrue(v[-3])
        for k,rows in frames.items():
            rows[rows[:,0]>=frames['H1'][-2,0],1:]*=1.001
        altered,_,_=m.join(frames)
        np.testing.assert_array_equal(x[:-2],altered[:-2])
        frames['M15']=frames['M15'][:-8]
        self.assertFalse(m.join(frames)[1][-1])

    def test_overlap_boundary(self):
        t=np.array([8,12,9,10,15])
        np.testing.assert_array_equal(m.purge(np.arange(5),t,10),[0,2])

    def test_cost_and_pessimistic_stop(self):
        b=m.synthetic()
        b[1,1:]=[1.1,1.12,1.08,1.11]
        for side in (-1,1):
            pnl,hours=m.exit_pips(b,0,side,.001,m.SPEC,'hold')
            self.assertEqual(hours,1)
            self.assertLess(pnl,-15)
        self.assertIsNone(m.benchmark_b(b,[],{},None))
        with self.assertRaises(ValueError):
            w.contract({**m.SPEC,'lot':.015})

    def test_insufficient_and_malformed(self):
        b=m.synthetic()
        for rows in (b[:10],b[::-1],np.full_like(b,np.nan)):
            with self.assertRaises(ValueError):
                m.dataset(rows,1)
        b[100,3]=2.
        with self.assertRaises(ValueError):
            m.dataset(b,1)

    def test_import_schema_and_integrity(self):
        with tempfile.TemporaryDirectory() as t:
            root=Path(t)
            (root/'imports').mkdir()
            p=root/'imports/mermaid.json'
            p.write_text(json.dumps({'closed':False,'frames':{}}))
            with patch.multiple(w,ROOT=root,SOURCE='import',MODELS=root,create=True):
                with self.assertRaisesRegex(ValueError,'IMPORT_SCHEMA'):
                    w.inputs()
                uid='a'*36
                (root/(uid+'.json')).write_text('tampered')
                with self.assertRaisesRegex(ValueError,'MODEL_INTEGRITY'):
                    w.load_model(dict(id=uid,hash='b'*64))
                with patch.object(Path,'read_text',side_effect=PermissionError()):
                    with self.assertRaises(PermissionError):
                        w.read(p)

    def test_no_external_modules(self):
        self.assertNotIn('MetaTrader5',sys.modules)
        self.assertNotIn('openai',sys.modules)
        self.assertEqual(m.combine(dict(a=np.array([1]),b=np.array([-1]),c=np.array([0])),np.ones((1,6)),[])['majority'][0],0)

    def test_reasons_partition_every_rejected_slot(self):
        with patch.multiple(w,np=np,m=m,create=True):
            b=np.zeros((600,5))
            b[:,0]=np.arange(600)*m.HOUR+1.7e12
            valid=np.ones(600,dtype=bool)
            valid[:199]=False
            valid[400]=False
            b[300:,0]+=48*m.HOUR
            r=w.reasons(b,valid)
            self.assertEqual(r,dict(warmup=199,gap=1,frames=1))
            frames={k:np.asarray(v,float) for k,v in m.simulation(2400).items()}
            bh=frames['H1']
            _,v,_=m.join(frames)
            y=m.targets(bh,np.zeros((len(bh),1)),v,m.COST)[1]
            r=w.reasons(bh,v)
            self.assertEqual(sum(r.values()),len(bh)-1-len(y))
