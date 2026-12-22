"""Closed-position summaries from mocked MT5 deals. No terminal."""
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace as D
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'python'))
from trade_review import closed_positions  # noqa: E402
from instrument import limits  # noqa: E402

mt = D(DEAL_TYPE_BUY=0, DEAL_TYPE_SELL=1, DEAL_ENTRY_IN=0, DEAL_ENTRY_OUT=1)


def deal(pid, ticket, kind, entry, t, price, profit=0., magic=0, comment='', symbol='EURUSD', volume=.01):
    return D(position_id=pid, ticket=ticket, type=kind, entry=entry, time_msc=t, price=price,
             profit=profit, commission=-.07, swap=0., fee=0., volume=volume, magic=magic,
             comment=comment, symbol=symbol)


class TradeReviewTests(unittest.TestCase):
    def test_manual_and_automatic_positions(self):
        off = 7200000
        deals = [
            deal(7, 1, 0, 0, 1000 + off, 1.1000),
            deal(7, 2, 1, 1, 5000 + off, 1.0990, profit=-1.0),
            deal(9, 3, 1, 0, 9000 + off, 1.0980, magic=123, comment='HA-123'),
            deal(9, 4, 0, 1, 9900 + off, 1.0960, profit=2.0, magic=123),
            deal(11, 5, 0, 0, 1, 1.1, symbol='XAUUSD'),       # other symbol
            deal(12, 6, 0, 0, 20000 + off, 1.1),               # still open
            D(position_id=0, ticket=7, type=2, entry=0, time_msc=1, price=0, profit=3005,
              commission=0, swap=0, fee=0, volume=0, magic=0, comment='', symbol=''),  # balance
        ]
        rows = closed_positions(mt, deals, 'EURUSD', off)
        self.assertEqual([r['source'] for r in rows], ['manual', 'auto'])
        m, a = rows
        self.assertEqual((m['side'], m['openedAt'], m['closedAt'], m['profit']), (1, 1000, 5000, -1.14))
        self.assertEqual((a['side'], a['profit']), (-1, 1.86))
        self.assertRegex(m['id'], r'^[a-f0-9]{12}$')
        self.assertNotIn('ticket', m)

    def test_partial_close_is_left_out(self):
        deals = [deal(5, 1, 0, 0, 1, 1.1, volume=.02), deal(5, 2, 1, 1, 2, 1.1, volume=.01)]
        self.assertEqual(closed_positions(mt, deals, 'EURUSD', 0), [])

    def test_gold_limits(self):
        self.assertEqual(limits('XAUUSD'), ('XAU', 100000))
        self.assertEqual(limits('EURUSD.m'), ('EUR', 10))


class BridgeOpTests(unittest.TestCase):
    def test_trades_op_needs_verified_offset(self):
        with patch.dict(sys.modules, {'MetaTrader5': Mock()}):
            import bridge
        with self.assertRaises(bridge.Unavailable):
            bridge.review_trades('EURUSD', {'offsetMs': 123}, {'symbol': 'EURUSD'})


if __name__ == '__main__':
    unittest.main()
