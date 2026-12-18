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
            y=m.trade_targets(bh,np.zeros((len(bh),1)),v,m.SPEC)[1]
            r=w.reasons(bh,v,len(y))
            self.assertEqual(sum(r.values()),len(bh)-1-len(y))
            self.assertGreaterEqual(r['path'],5)  # last five decisions still open


class TripleBarrierTests(unittest.TestCase):
    """Labels and A scores are the simulated SL/TP/timeout trade itself."""

    def setUp(self):
        self.frames={k:np.asarray(v,float) for k,v in m.simulation(2400).items()}
        self.b=self.frames['H1']
        self.x,self.v,_=m.join(self.frames)

    def test_label_is_the_sign_of_the_simulated_trade(self):
        x,y,out,t,i=m.trade_targets(self.b,self.x,self.v,m.SPEC)
        atr=m.indicators(self.b)[:,3]
        self.assertGreater(len(i),350)
        self.assertFalse(((out['net']>0).all(1)).any())
        for n in range(0,len(i),97):
            sell,buy=(m.simulate_exit(self.b,i[n],s,atr[i[n]],m.SPEC,'hold') for s in (-1,1))
            self.assertAlmostEqual(out['net'][n,0],sell['net'])
            self.assertAlmostEqual(out['net'][n,1],buy['net'])
            self.assertEqual(y[n],1 if buy['net']>0 else -1 if sell['net']>0 else 0)
            self.assertEqual(t[n],self.b[i[n],0]+m.HOUR)
        self.assertEqual(set(np.unique(y)),{-1,0,1})

    def test_needs_six_closed_consecutive_bars(self):
        _,_,_,_,i=m.trade_targets(self.b,self.x,self.v,m.SPEC)
        self.assertLessEqual(i[-1],len(self.b)-7)
        self.assertIsNone(m.trade_outcome(self.b,len(self.b)-6,m.SPEC))
        self.assertIsNotNone(m.trade_outcome(self.b,len(self.b)-7,m.SPEC))
        b=self.b.copy()
        j=int(i[len(i)//2])
        b[j+3:,0]+=48*m.HOUR
        self.assertIsNone(m.trade_outcome(b,j,m.SPEC))
        self.assertNotIn(j,m.trade_targets(b,self.x,self.v,m.SPEC)[4])

    def test_future_bars_change_labels_never_features(self):
        x,y,_,_,i=m.trade_targets(self.b,self.x,self.v,m.SPEC)
        b=self.b.copy()
        j=int(i[100])
        b[j+1,1:]=[b[j+1,1],b[j+1,1]+.01,b[j+1,1]-.00001,b[j+1,1]+.01]
        frames=dict(self.frames,H1=b)
        z,v,_=m.join(frames)
        np.testing.assert_array_equal(self.x[:j+1],z[:j+1])
        x2,y2,_,_,i2=m.trade_targets(b,z,v,m.SPEC)
        self.assertEqual(y2[list(i2).index(j)],1)

    def test_purge_covers_the_six_bar_label(self):
        r=m.experiment(self.b,(self.x,self.v,m.join(self.frames)[2]),m.COST,'synthetic')[0]
        self.assertEqual(r['params']['horizon'],6)
        self.assertEqual(r['basis']['label'],m.LABEL)
        for f in r['folds']+[r['holdout']]:
            self.assertLess(f['last_train_outcome_ms'],f['first_test_decision_ms'])
        s=r['combined']['majority']
        for key in ('grossProfitFactor','baseline','sides','sessions','exits','tradeStandardError'):
            self.assertIn(key,s)
        self.assertAlmostEqual(sum(e['share'] for e in s['exits'].values()),1)
        self.assertEqual(r['combined']['wait']['trades'],0)

    def test_trade_metrics_baseline_and_gross(self):
        out=dict(net=np.array([[-3.,5.],[2.,-6.],[-1.,-2.]]),gross=np.array([[-1.5,6.5],[3.5,-4.5],[.5,-.5]]),
                 y=np.array([1,-1,0]),t=np.array([0,8,13])*m.HOUR,ambiguous=np.zeros((3,2),bool),
                 reason=np.array([['stop','target'],['timeout','stop'],['timeout','timeout']],dtype=object))
        s=m.trade_metrics([1,1,-1],out)
        self.assertEqual(s['trades'],3)
        self.assertAlmostEqual(s['net_pips'],5-6-1)
        self.assertAlmostEqual(s['precision'],1/3)
        self.assertAlmostEqual(s['profitFactor'],5/7)
        self.assertAlmostEqual(s['grossProfitFactor'],(6.5+.5)/4.5)
        self.assertAlmostEqual(s['cost_per_trade'],1.5)
        self.assertAlmostEqual(s['baseline']['precision'],(1+1+0)/2/3)
        self.assertAlmostEqual(s['baseline']['mean_per_trade'],(-3+5+2-6-1-2)/6)
        self.assertEqual(s['sides']['BUY']['trades'],2)
        self.assertEqual(s['sessions']['asia']['trades'],1)
        self.assertEqual(s['sessions']['london']['trades'],1)
        self.assertEqual(s['sessions']['overlap']['trades'],1)
        self.assertAlmostEqual(s['exits']['timeout']['share'],1/3)


class Section60FrameTests(unittest.TestCase):
    """Section 60 M6: session gaps are not missing bars; real gaps still are."""

    @staticmethod
    def weekdays_only():
        import datetime as dt
        frames={k:np.asarray(v,float) for k,v in m.simulation(3500).items()}
        keep={}
        for k,rows in frames.items():
            days=np.array([dt.datetime.fromtimestamp(t/1000,dt.timezone.utc).weekday() for t in rows[:,0]])
            keep[k]=rows[days<5]
        return keep

    def test_continuous_data_matches_the_previous_rule(self):
        frames={k:np.asarray(v,float) for k,v in m.simulation(2400).items()}
        t=frames['H1'][:,0]+m.HOUR
        for k,ms in m.PERIOD.items():
            available=frames[k][:,0]+ms
            j=np.searchsorted(available,t,side='right')-1
            old=t-available[np.maximum(0,j)]>=ms
            np.testing.assert_array_equal(m.stale_frame(available,j,t,ms,frames['H1'][:,0]),old)

    def test_weekend_is_not_missing_but_a_trading_day_gap_is(self):
        import datetime as dt
        frames=self.weekdays_only()
        b=frames['H1']
        t=b[:,0]+m.HOUR
        monday=np.array([dt.datetime.fromtimestamp(x/1000,dt.timezone.utc).weekday()==0 for x in b[:,0]])
        for k in ('D1','H4'):
            ms=m.PERIOD[k]
            available=frames[k][:,0]+ms
            j=np.searchsorted(available,t,side='right')-1
            stale=m.stale_frame(available,j,t,ms,b[:,0])
            ready=j>=59
            self.assertFalse(stale[ready].any(), k)
            # The previous wall-clock rule rejected these Monday decisions.
            self.assertTrue((t-available[np.maximum(0,j)]>=ms)[ready & monday].any(), k)
        _,valid,_=m.join(frames)
        self.assertTrue(valid[monday].any())
        # Remove one Wednesday D1 bar: the market traded, so the bar is missing.
        d1=frames['D1']
        wed=[i for i,x in enumerate(d1[:,0]) if i>70 and
             dt.datetime.fromtimestamp(x/1000,dt.timezone.utc).weekday()==2][0]
        gone=d1[wed,0]
        frames['D1']=np.delete(d1,wed,axis=0)
        _,missing,_=m.join(frames)
        hit=(t>gone+m.PERIOD['D1'])&(t<gone+2*m.PERIOD['D1'])
        self.assertTrue(hit.any())
        self.assertFalse(missing[hit].any())

    def test_no_look_ahead_after_the_weekend(self):
        frames=self.weekdays_only()
        x,v,_=m.join(frames)
        cut=frames['H1'][-30,0]
        trimmed={k:rows[rows[:,0]<cut] for k,rows in frames.items()}
        tx,tv,_=m.join(trimmed)
        n=len(trimmed['H1'])
        # Eligibility and features of past decisions never depend on later bars.
        np.testing.assert_array_equal(v[:n-1],tv[:n-1])
        np.testing.assert_array_equal(x[:n-1],tx[:n-1])
