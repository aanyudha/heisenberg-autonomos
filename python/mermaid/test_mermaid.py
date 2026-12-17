import unittest
from mermaid import synthetic, features, dataset, evaluate, metrics, HOUR
import numpy as np

class ResearchTests(unittest.TestCase):
    def test_prefix(self):
        b=synthetic()
        np.testing.assert_allclose(features(b)[:550],features(b[:550]))
    def test_future_changes_label_only(self):
        b=synthetic()
        x,_,_,_=dataset(b,1)
        b[200,1:]=[1,1.01,1,1.01]
        z,y,_,_=dataset(b,1)
        np.testing.assert_equal(x[0],z[0])
        self.assertEqual(y[0],1)
    def test_gap(self):
        b=synthetic()
        b[500:,0]+=48*HOUR
        self.assertNotIn(b[499,0]+HOUR,dataset(b,1)[3])
    def test_invalid(self):
        b=synthetic()
        for c in [-1,np.nan]:
            with self.assertRaises(ValueError): dataset(b,c)
        b[1]=b[0]
        with self.assertRaises(ValueError): dataset(b,1)
    def test_costs(self):
        m=metrics([1,-1,0],np.array([5.,2.,6.]),1)
        self.assertEqual((m['trades'],m['net_pips'],m['max_closed_drawdown_pips']),(2,1.,3.))
    def test_walk_forward(self):
        r=evaluate(synthetic(),1,'synthetic')
        self.assertFalse(r['execution_allowed'])
        self.assertEqual(len(r['folds']),4)
        self.assertEqual(r['combined']['wait']['net_pips'],0)
        for f in r['folds']:
            self.assertLess(f['last_train_outcome_ms'],f['first_test_decision_ms'])
