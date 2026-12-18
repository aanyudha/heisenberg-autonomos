"""Offline contract tests. The terminal library is replaced before importing bridge."""
import json
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'python'))
with patch.dict(sys.modules, {'MetaTrader5': Mock()}):
    import bridge
    import workspace
    import market_clock


class WorkspaceTests(unittest.TestCase):
    def setUp(self):
        self.t = json.loads(Path('workspace.json').read_text(encoding='utf8'))
        self.t.update(symbol='EURUSD', id='test')
        self.t['roles'] = {'M5': 'test'}

    def test_broker_session_clock_and_dst(self):
        for offset in (0, -18000, 7200, 10800, 20700):
            now = 1700000000
            raw = now+offset
            sample = dict(current=raw, trade=raw, gmt=now, sent=now, received=now+.1, elapsed=.1)
            tick = Mock(time=raw, time_msc=raw*1000+10)
            audit = market_clock.normalize(tick, sample, now*1000+110)
            self.assertEqual((audit['status'], audit['tickAgeMs']), ('CURRENT', 100))
            self.assertEqual(audit['rawAgeMs'], 100-offset*1000)
            charts = {'M5': dict(at=(raw-300)*1000)}
            frames = {'M5': [[(raw-300)*1000]]}
            stamps = market_clock.project(frames, charts, offset)
            self.assertEqual(charts['M5']['rawAt'], stamps['M5'][0])
            self.assertEqual(charts['M5']['at'], (now-300)*1000)
            self.assertEqual(charts['M5']['at'], frames['M5'][0][0])

    def test_clock_rejects_drift_stale_future_and_malformed_ticks(self):
        c = dict(current=10000, trade=10000, gmt=10000, sent=10000, received=10000.1, elapsed=.1)
        def check(ms, clock=c, sec=None):
            return market_clock.normalize(Mock(time=ms//1000 if sec is None else sec, time_msc=ms),
                                          clock, 10000100)
        self.assertEqual(check(10000101)['tickAgeMs'], -1)
        self.assertEqual(check(10000101)['status'], 'FUTURE')
        self.assertEqual(check(9990099)['status'], 'STALE')
        self.assertEqual(check(10000000, None)['status'], 'NO_CLOCK')
        self.assertEqual(check(10000000, sec=9999)['status'], 'TICK_MISMATCH')
        for change in [dict(trade=10003), dict(current=9900), dict(elapsed=1),
                       dict(trade=64000,current=64000), dict(gmt=9900)]:
            self.assertEqual(check(10000000, {**c, **change})['status'], 'CLOCK_DRIFT')

    def test_reads_only_closed_bars(self):
        mt = Mock(TIMEFRAME_M5=5)
        mt.copy_rates_from_pos.return_value = [dict(time=300, open=2, high=3, low=1, close=2)] * 60
        bars = workspace.collect(mt, 'EURUSD', ['M5'])
        mt.copy_rates_from_pos.assert_called_once_with('EURUSD', 5, 1, 500)
        self.assertEqual(bars['M5'][0], [300000, 2., 3., 1., 2.])
        with self.assertRaises(ValueError):
            workspace.collect(mt, 'EURUSD', ['invalid'])

    def test_manager_nonce_and_parameter_roundtrip(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / 'MQL5' / 'Files'
            root.mkdir(parents=True)
            nonce = 'a' * 32
            reply = root / 'HA53_reply.txt'
            reply.write_text(nonce+'\nclock|300|300|300|300\nM5|300|1.2|1.1|1.0|54|0.1|verified')
            import struct, zlib
            def chunk(kind, data):
                return struct.pack('>I', len(data))+kind+data+struct.pack('>I',zlib.crc32(kind+data))
            image = root / 'HA53_M5.png'
            raw = b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',960,600,8,6,0,0,0))
            raw += chunk(b'IDAT', zlib.compress((bytes([0])+bytes(range(256))*15)*600))+chunk(b'IEND',b'')
            image.write_bytes(raw)
            self.assertEqual(workspace.chart_png(image),raw)
            with patch.object(workspace.uuid, 'uuid4', return_value=Mock(hex=nonce)), patch.object(workspace.time, 'sleep'):
                result, clock = workspace.inspect(tmp, self.t)
                self.assertEqual(result['M5']['at'], 300000)
                args = (root / 'HA53_request.txt').read_text().split('|')
                self.assertEqual(args[4:10], ['20', '50', '14', '14', '30', '70'])
                self.assertEqual(workspace.colour('#3B82F6'), 0xF6823B)
                reply.write_text('wrong')
                with self.assertRaises(TimeoutError):
                    workspace.inspect(tmp, self.t)
            for bad in (raw[:8]+bytes(200),raw[:-1],raw[:70]+b'corrupt'+raw[77:]):
                image.write_bytes(bad)
                with self.assertRaises(ValueError):
                    workspace.chart_png(image)

    def test_preflight_rejection_is_not_a_timeout(self):
        with patch.object(bridge, 'mt') as mt:
            result = bridge.submit('EURUSD', {}, self.t, False)
            self.assertTrue(result['unsent'])
            mt.order_send.assert_not_called()
            with patch.object(bridge, 'execute', return_value={'mock': True}):
                mt.order_send.side_effect = TimeoutError()
                with self.assertRaises(TimeoutError):
                    bridge.submit('EURUSD', {}, self.t, True)
                mt.order_send.assert_called_once()

    def test_history_costs_partial_fills_separate_fees_and_direction(self):
        from types import SimpleNamespace as Obj
        from cost_history import aggregate
        sdk = Obj(DEAL_TYPE_BUY=0, DEAL_TYPE_SELL=1, DEAL_TYPE_COMMISSION=7,
                  DEAL_ENTRY_IN=0, DEAL_ENTRY_OUT=1, ORDER_TYPE_BUY=0, ORDER_TYPE_SELL=1)
        def deal(ticket, side, volume, price, commission, pid=12):
            return Obj(ticket=ticket, order=ticket, type=side, entry=side, position_id=pid,
                       symbol='EURUSD', fee=0., commission=commission, price=price,
                       time_msc=100+ticket, volume=volume)
        rows = [deal(1,0,.4,1.1001,-1),deal(2,0,.6,1.1,-2),
                deal(3,1,.75,1.1001,0),deal(4,1,.25,1.0999,0),
                deal(5,0,1,1.1,0,13),deal(6,1,1,1.1,-4,13)]
        orders = [Obj(symbol='EURUSD',ticket=d.order,type=d.type,position_id=d.position_id,
                      time_setup_msc=90,time_done_msc=120,price_open=1.1,volume_initial=1) for d in rows]
        fee = deal(7,7,0,0,0)
        fee.profit=-1
        def calc(records):
            return aggregate(sdk,records,orders,'EURUSD',50,200)
        result=calc([fee,*rows])
        self.assertEqual((result['count'],result['lots'],result['commissionUSD']),(2,2,4))
        self.assertAlmostEqual(result['adverse'],.65/4)
        self.assertAlmostEqual(result['favorable'],.75/4)
        self.assertTrue(result['complete'])
        self.assertIsNone(calc(rows[:3])['commissionUSD'])
        self.assertIsNone(calc([])['commissionUSD'])
        fee.position_id=0
        self.assertIsNone(calc([fee,*rows])['commissionUSD'])
        orders[0].price_open=0
        self.assertFalse(calc(rows)['complete'])
        self.assertNotIn('position',json.dumps(result))

    def test_history_rechecks_identity_before_export(self):
        with patch.object(bridge,'mt') as sdk, patch.object(bridge,'connect') as connect:
            connect.side_effect=[None,bridge.Unavailable('ACCOUNT_CHANGED')]
            sdk.history_deals_get.return_value=[]
            sdk.history_orders_get.return_value=[]
            with self.assertRaises(bridge.Unavailable):
                bridge.analyze_costs('EURUSD',self.t)
            sdk.order_send.assert_not_called()

    def test_read_only_contract_allowlist(self):
        from types import SimpleNamespace as Obj
        spec = Obj(point=.00001, digits=5, trade_tick_value_loss=1.1, description='Euro', trade_freeze_level=0,
                   swap_long=-3, swap_short=2, spread_float=True, volume_step=float('nan'))
        with patch.object(bridge,'mt') as sdk:
            c=bridge.research_contract('EURUSD',spec,Obj(bid=1.1,ask=1.10012),
                                       Obj(currency='USD',login=123,company='Demo'),123456)
            self.assertEqual((c['description'],c['broker'],c['trade_freeze_level'],c['pip']),('Euro','Demo',0,.0001))
            self.assertEqual(c['spreadPips'],1.2)
            self.assertIsNone(c['volume_min'])
            self.assertIsNone(c['volume_step'])
            self.assertEqual(c['swap_long'],-3)
            self.assertNotIn('login',c)
            sdk.order_send.assert_not_called()

    def test_probe_uses_mock_sdk_and_clock_only(self):
        import diagnostics
        sdk = Mock(__version__='fixture')
        sdk.account_info.return_value = Mock(login=100, server='fixture', currency='USD',
            trade_mode=0, balance=1., equity=1., margin=0., margin_free=1.)
        sdk.symbol_info_tick.return_value = Mock(time=17200, time_msc=17200000)
        clock = dict(current=17200, trade=17200, gmt=10000, sent=10000, received=10000.1, elapsed=.1)
        with patch.dict(sys.modules, {'MetaTrader5':sdk,'win32api':Mock(),'bridge':bridge}), \
             patch.object(diagnostics,'running_count',return_value=1), \
             patch.object(diagnostics,'configured_path', return_value=Path('fixture.exe')), \
             patch.object(diagnostics.sys,'platform','win32'), patch.object(bridge,'desktop',return_value=True), \
             patch.dict(diagnostics.os.environ,MT5_ACCOUNT_LOGIN='100',MT5_SERVER='fixture'), \
             patch.object(diagnostics.workspace,'inspect',return_value=(None,clock)), \
             patch.object(diagnostics.time,'time',return_value=10000.25):
            result=diagnostics.diagnose(True)
        self.assertTrue(result['pinned'])
        self.assertEqual(result['tickAgeMs'],250)
        sdk.order_send.assert_not_called()
        sdk.shutdown.assert_called_once()

    def test_missing_or_ambiguous_terminal_never_initializes_sdk(self):
        with patch.object(bridge, 'ready', False), patch.object(bridge, 'mt') as mt:
            for count in (0, 2):
                with patch.object(bridge, 'running_count', return_value=count):
                    with self.assertRaisesRegex(bridge.Unavailable, 'TERMINAL_REQUIRED'):
                        bridge.snapshot('EURUSD', self.t, True)
            mt.initialize.assert_not_called()

    @patch.object(bridge, 'ready', False)
    @patch.object(bridge, 'running_count', return_value=1)
    def test_no_live_snapshot_or_chart_setup(self, _count):
        with patch.object(bridge, 'mt') as mt:
            mt.ACCOUNT_TRADE_MODE_DEMO = 0
            mt.account_info.return_value.trade_mode = 2
            with self.assertRaisesRegex(bridge.Unavailable, 'ACCOUNT_CHANGED'):
                bridge.snapshot('EURUSD', self.t, True)
            mt.symbol_select.assert_not_called()
            mt.order_send.assert_not_called()

    def _rates_env(self, mt, now):
        mt.ACCOUNT_TRADE_MODE_DEMO = 0
        mt.account_info.return_value = Mock(trade_mode=0, login=100, server='srv', currency='USD')
        mt.terminal_info.return_value = Mock(connected=True)
        mt.symbol_select.return_value = True
        mt.symbol_info.return_value = Mock(currency_base='EUR', currency_profit='USD')
        period = 3600000
        closed = now - now % period - period
        bars = [dict(time=(closed - i * period) // 1000, open=1.1, high=1.2, low=1.0, close=1.15)
                for i in range(3)][::-1]
        forming = dict(time=(closed + period) // 1000, open=1.1, high=1.2, low=1.0, close=1.1)
        return bars, forming, period

    def test_rates_reads_only_closed_history_and_never_sends_orders(self):
        now = int(time.time() * 1000)
        with patch.object(bridge, 'ready', True), \
             patch.dict(bridge.os.environ, MT5_ACCOUNT_LOGIN='100', MT5_SERVER='srv'), \
             patch.object(bridge, 'mt') as mt:
            bars, forming, period = self._rates_env(mt, now)
            mt.copy_rates_range.return_value = bars + [forming]
            rows = bridge.rates('EURUSD', dict(frame='H1', offsetMs=0, **{'from': now - 10 * period, 'to': now}), self.t)
            self.assertEqual([r[0] for r in rows], [b['time'] * 1000 for b in bars])
            self.assertTrue(all(r[0] + period <= now for r in rows))
            mt.copy_rates_range.assert_called_once()
            mt.order_send.assert_not_called()
            mt.history_deals_get.assert_not_called()
            offset = 20700000
            mt.copy_rates_range.return_value = [dict(b, time=b['time']+offset//1000) for b in bars+[forming]]
            projected = bridge.rates('EURUSD', {'frame':'H1','from':now-10*period,'to':now,'offsetMs':offset}, self.t)
            self.assertEqual([r[0]-offset for r in projected], [r[0] for r in rows])
            mt.positions_get.assert_not_called()

    def test_rates_rejects_bad_frames_windows_and_bars(self):
        now = int(time.time() * 1000)
        period = 3600000
        with patch.object(bridge, 'ready', True), \
             patch.dict(bridge.os.environ, MT5_ACCOUNT_LOGIN='100', MT5_SERVER='srv'), \
             patch.object(bridge, 'mt') as mt:
            bars, _forming, _ = self._rates_env(mt, now)
            mt.copy_rates_range.return_value = bars
            for intent in (dict(frame='M1', **{'from': now - 1000, 'to': now}),
                           dict(frame='H1', offsetMs=0, **{'from': now, 'to': now}),
                           dict(frame='H1', offsetMs=0, **{'from': now - 1000, 'to': now + 120000}),
                           dict(frame='H1', offsetMs=0, **{'from': 'x', 'to': now})):
                with self.assertRaises(ValueError):
                    bridge.rates('EURUSD', intent, self.t)
            mt.copy_rates_range.return_value = bars[:1] + [dict(time=bars[0]['time'] + 1, open=1.1,
                                                               high=1.2, low=1.0, close=1.1)]
            with self.assertRaises(ValueError):
                bridge.rates('EURUSD', dict(frame='H1', offsetMs=0, **{'from': now - 10 * period, 'to': now}), self.t)
            mt.copy_rates_range.return_value = None
            with self.assertRaises(bridge.Unavailable):
                bridge.rates('EURUSD', dict(frame='H1', offsetMs=0, **{'from': now - 10 * period, 'to': now}), self.t)

    def test_rates_rechecks_pin_and_requires_offset(self):
        now = int(time.time()*1000)
        with patch.object(bridge, 'ready', True), \
             patch.dict(bridge.os.environ, MT5_ACCOUNT_LOGIN='100', MT5_SERVER='srv'), \
             patch.object(bridge, 'mt') as mt:
            bars, _, period = self._rates_env(mt, now)
            intent = {'frame':'H1', 'from':now-10*period, 'to':now}
            with self.assertRaisesRegex(bridge.Unavailable, 'NO_CLOCK'):
                bridge.rates('EURUSD', intent, self.t)
            mt.copy_rates_range.assert_not_called()
            mt.copy_rates_range.return_value = bars
            mt.account_info.side_effect = [mt.account_info.return_value, Mock(trade_mode=2)]
            with self.assertRaisesRegex(bridge.Unavailable, 'ACCOUNT_CHANGED'):
                bridge.rates('EURUSD', dict(intent, offsetMs=0), self.t)

    def test_rates_requires_demo_account_pin(self):
        now = int(time.time() * 1000)
        with patch.object(bridge, 'ready', True), \
             patch.dict(bridge.os.environ, MT5_ACCOUNT_LOGIN='100', MT5_SERVER='srv'), \
             patch.object(bridge, 'mt') as mt:
            bars, _forming, period = self._rates_env(mt, now)
            mt.copy_rates_range.return_value = bars
            mt.account_info.return_value = Mock(trade_mode=2, login=100, server='srv', currency='USD')
            with self.assertRaisesRegex(bridge.Unavailable, 'ACCOUNT_CHANGED'):
                bridge.rates('EURUSD', dict(frame='H1', offsetMs=0, **{'from': now - 10 * period, 'to': now}), self.t)
            mt.copy_rates_range.assert_not_called()
            mt.account_info.return_value = Mock(trade_mode=0, login=100, server='other', currency='USD')
            with self.assertRaisesRegex(bridge.Unavailable, 'ACCOUNT_CHANGED'):
                bridge.rates('EURUSD', dict(frame='H1', offsetMs=0, **{'from': now - 10 * period, 'to': now}), self.t)


if __name__ == '__main__':
    unittest.main()
