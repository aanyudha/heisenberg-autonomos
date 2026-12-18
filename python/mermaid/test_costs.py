import unittest
import costs

BROKER = dict(version=1, symbol='EURUSD', currency='USD', at=1704067200000,
              bid=1.1, ask=1.10025, digits=5, point=.00001, trade_tick_size=.00001,
              trade_tick_value=1, trade_tick_value_loss=1.2, trade_tick_value_profit=1,
              volume_min=.01, volume_step=.01, volume_max=20, trade_contract_size=100000,
              marginBuy=1100,marginSell=1100,trade_stops_level=0,trade_freeze_level=0)
OWNER = dict(version=1,symbol='EURUSD',spread=1,commission=.5,slippage=.1,latency=.2,
             swapLong=.1,swapShort=-.1,lot=.1)


class Costs(unittest.TestCase):
    def test_scheduled_swap_and_credits(self):
        spec=costs.normalize(BROKER,OWNER,'EURUSD')
        spec['schedule']=[22,3]
        wed=1704067200000+(48+21)*3600000
        self.assertAlmostEqual(costs.settlement(0,1,2,spec,wed)['net'],-1.1)
        self.assertAlmostEqual(costs.settlement(0,-1,2,spec,wed)['net'],-.5)
        self.assertEqual(costs.rollovers(wed+3600000,6,spec['schedule']),0)
        self.assertEqual(costs.rollovers(wed+72*3600000,2,spec['schedule']),0)

    def test_evidence(self):
        for key, value in [('digits',True),('trade_tick_size',0),('volume_min',None),
                           ('point',.01),('currency','EUR'),('volume_step',float('nan'))]:
            with self.assertRaises(ValueError):
                costs.normalize({**BROKER,key:value},OWNER,'EURUSD')
        for change in [dict(lot=.015),dict(spread=.05),dict(latency=None),dict(commission=-1),
                       dict(slippage=True),dict(token='x'),dict(version=2)]:
            with self.assertRaises(ValueError):
                costs.normalize(BROKER,{**OWNER,**change},'EURUSD')
        with self.assertRaisesRegex(ValueError,'NO_COST_FILE'):
            costs.normalize(BROKER,None,'EURUSD')

    def test_directional_settlement(self):
        s=costs.normalize(BROKER,OWNER,'EURUSD')
        self.assertEqual(s['spread'],1)
        long=costs.settlement(9,1,2,s)
        self.assertAlmostEqual(long['gross'],10)
        self.assertAlmostEqual(long['net'],8)
        self.assertAlmostEqual(long['costs'],2)
        self.assertAlmostEqual(long['usd'],9-1.2)
        short=costs.settlement(-11,-1,2,s)
        self.assertAlmostEqual(short['net'],-11.6)
        self.assertAlmostEqual(short['usd'],-11.8*1.2+.2)
        s['tickValueProfit']=None
        self.assertIsNone(costs.settlement(9,1,2,s)['usd'])

class ReferenceExits(unittest.TestCase):
    def setUp(self):
        import mermaid as m
        self.m=m
        self.b=m.synthetic()[:7]
        self.b[:,1:]=[1.1,1.1002,1.0998,1.1]
        self.s=costs.normalize(BROKER,OWNER,'EURUSD')

    def result(self,side=1,rule='hold'):
        return self.m.simulate_exit(self.b,0,side,.001,self.s,rule)

    def test_timeout_costs_and_ask(self):
        for side in (1,-1):
            r=self.result(side)
            self.assertEqual((r['hours'],r['reason']),(6,'timeout'))
            self.assertAlmostEqual(r['gross'],0)
            self.assertAlmostEqual(r['net'],-1.8-side*.6)
            self.assertEqual(self.result(side,'early')['hours'],1)

    def test_stop_first_and_gap(self):
        self.b[1,2:4]=[1.104,1.096]
        for side in (1,-1):
            r=self.result(side)
            self.assertTrue(r['ambiguous'])
            self.assertAlmostEqual(r['gross'],-14)
        self.b[1,2:4]=[1.1002,1.0998]
        self.b[2,1:]=[1.098,1.104,1.097,1.1]
        r=self.result()
        self.assertEqual(r['reason'],'gap')
        self.assertAlmostEqual(r['gross'],-20)
        self.assertFalse(r['ambiguous'])

    def test_target_and_delayed_protection(self):
        self.b[1,2:4]=[1.1031,1.099]
        self.assertEqual(self.result()['reason'],'target')
        self.b[1,2:4]=[1.1001,1.0969]
        self.assertEqual(self.result(-1)['reason'],'target')
        self.b[1,1:]=[1.1,1.1022,1.0999,1.1021]
        self.b[2,1:]=[1.1021,1.1023,1.0999,1.1]
        for rule,gross in [('breakEven',1),('trailing',6)]:
            r=self.result(1,rule)
            self.assertEqual(r['hours'],2)
            self.assertAlmostEqual(r['gross'],gross)

    def test_missing_weekend_and_rounding(self):
        import numpy as np
        self.assertAlmostEqual(self.m.simulate_exit(self.b,0,1,.001001,self.s,'hold')['risk'],.00151)
        self.b[4:,0]+=48*self.m.HOUR
        self.assertIsNone(self.m.benchmark_b(self.b,np.array([0,1]),{'buy':np.ones(2)},self.s))

    def test_frozen_replay_integrity_and_identity(self):
        from unittest.mock import patch
        from pathlib import Path
        import worker as w, tempfile, numpy as np, json
        m=self.m
        raw={k:np.round(v,5).tolist() for k,v in m.simulation(2400).items()}
        native={k:[int(r[0]) for r in rows] for k,rows in raw.items()}
        lineage=m.digest([raw,None,'terminal session projection',native,'w',m.PARAM])
        frames={k:np.array(v) for k,v in raw.items()}
        model=dict(lineage=lineage,features=m.join(frames)[2],weights={},cost=m.COST)
        with tempfile.TemporaryDirectory() as d, patch.multiple(w,DATA=Path(d),np=np,m=m,
                REQ=dict(workspace='w'),create=True),patch.object(m,'predict',
                side_effect=lambda weights,x,names:dict(buy=np.ones(len(x)))):
            p=Path(d)/(lineage+'.json')
            pricing=dict(broker=BROKER,spec=self.s)
            self.assertEqual(w.replay(model,pricing,'sample')['reason'],'DATASET_INTEGRITY')
            p.write_text(json.dumps(dict(frames=raw,rawTimes=native)))
            one=w.replay(model,pricing,'sample')
            self.assertEqual(one,w.replay(model,pricing,'sample'))
            two=w.replay(model,dict(pricing,spec=dict(self.s,commission=.9)),'sample')
            self.assertNotEqual(one['id'],two['id'])
            self.assertEqual(one['exits']['buy']['hold']['gross'],two['exits']['buy']['hold']['gross'])
            p.write_text(json.dumps(dict(frames=raw,rawTimes={})))
            self.assertEqual(w.replay(model,pricing,'sample')['reason'],'DATASET_INTEGRITY')
