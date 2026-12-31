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

    def test_demo_fok_preflight_and_last_moment_identity(self):
        now = int(time.time()*1000)
        sdk = Mock(ACCOUNT_TRADE_MODE_DEMO=0)
        sdk.account_info.return_value = Mock(login=99, server='mock', trade_mode=0, currency='USD',
                                             equity=10000, margin_free=9000, margin_mode=2)
        sdk.terminal_info.return_value = Mock(connected=True, tradeapi_disabled=False, trade_allowed=True)
        sdk.positions_get.return_value = sdk.orders_get.return_value = ()
        sdk.symbol_info.return_value = Mock(filling_mode=1, trade_exemode=2, digits=5)
        sdk.symbol_info_tick.return_value = Mock(ask=1.1001, bid=1.1, time=now//1000, time_msc=now)
        sdk.ORDER_TYPE_BUY, sdk.ORDER_TYPE_SELL = 0, 1
        sdk.order_calc_profit.side_effect = lambda kind, sym, qty, price, end: (end-price)*(1-2*kind)*qty*100000
        sdk.order_calc_margin.return_value = 100
        sdk.order_check.return_value.retcode = 0
        sdk.order_send.return_value.retcode = 10009
        bar = [now-300000,1,1,1,1]
        q = dict(inspection=dict(clock=dict(status='CURRENT', rawAt=now, rawSeconds=now//1000),
                  session=True, trading=True, charts=dict(M5=dict(values=[1],at=bar[0]))),
                 frames=dict(M5=[bar]), bars=[bar], at=now, bid=1.1, ask=1.1001, tick=.00001,
                 minimum=.01, maximum=1, step=.01, value=1, distance=.0001,
                 demo=dict(equity=10000, free=9000, positions=0, pending=0))
        order = dict(id=11, template='test', lastBars=dict(M5=bar), evidence=dict(M5=[1]),
                     bar=bar[0], equity=10000, at=now, expires=now+8000, side=1, entry=1.1001,
                     volume=.1, stop=1.0991, target=1.1031, budget=50, rr=2, costFloor=9)
        with patch.object(bridge,'mt',sdk), patch.object(bridge,'snapshot',return_value=q), patch.dict(
                'os.environ', DEMO_EXECUTION='true', MT5_ACCOUNT_LOGIN='99', MT5_SERVER='mock'):
            for changes in (dict(stop=1.2), dict(target=1), dict(volume=.011), dict(budget=1)):
                self.assertTrue(bridge.submit('EURUSD',dict(order,**changes),self.t,True)['unsent'])
            sdk.symbol_info.return_value.filling_mode = 2
            self.assertTrue(bridge.submit('EURUSD',order,self.t,True)['unsent'])
            sdk.symbol_info.return_value.filling_mode = 1
            account = sdk.account_info.return_value
            sdk.account_info.side_effect = [account, account, Mock(login=11, trade_mode=2)]
            self.assertTrue(bridge.submit('EURUSD',order,self.t,True)['unsent'])
            sdk.order_send.assert_not_called()
            sdk.account_info.side_effect = None
            self.assertEqual(bridge.submit('EURUSD',order,self.t,True)['retcode'],10009)
            sdk.order_send.assert_called_once()

            # Exactly 2R after costs passes at any price; one tick less never does.
            tick = sdk.symbol_info_tick.return_value
            sent = sdk.order_send.call_count
            for k in range(60):
                bid = round(1.06+k*.00037, 5)
                q.update(bid=bid, ask=round(bid+.0001, 5))
                tick.bid, tick.ask = q['bid'], q['ask']
                for side in (1, -1):
                    entry = q['ask'] if side == 1 else q['bid']
                    for short in (1, 0):
                        plan = dict(order, side=side, entry=entry, volume=.07, stop=round(entry-side*.001, 5),
                                    target=round(entry+side*(227-short)*.00001, 5))
                        result = bridge.submit('EURUSD', plan, self.t, True)
                        self.assertEqual('unsent' in result, bool(short), (bid, side, short))
            self.assertEqual(sdk.order_send.call_count, sent+120)

    def test_owner_only_protection_and_close(self):
        intent = dict(id=121, side=1, entry=1.1, volume=.1, ticket=123, identifier=44,
                      stop=1.09, target=1.15, policy='trailing')
        req = dict(position=intent, stop=1.11, expires=time.time()*1000+5000)
        q = dict(demo=dict(**intent, owned=1, positions=1, pending=0, tag=121),
                 tick=.00001, distance=.0001, bid=1.12, ask=1.1201,
                 inspection=dict(charts=True, session=True, trading=True, clock=dict(status='CURRENT', rawAt=123)))
        sdk = Mock(POSITION_TYPE_BUY=0, ACCOUNT_TRADE_MODE_DEMO=0)
        sdk.symbol_info.return_value = Mock(digits=5, trade_exemode=2, filling_mode=1)
        sdk.order_check.return_value.retcode = 0
        sdk.orders_get.return_value = ()
        sdk.terminal_info.return_value = Mock(connected=True, trade_allowed=True, tradeapi_disabled=False)
        sdk.account_info.return_value = Mock(currency='USD', trade_mode=0, login=99, server='mock')
        sdk.symbol_info_tick.return_value = Mock(bid=1.12, ask=1.1201, time_msc=123)
        sdk.account_info.return_value.margin_mode = 0
        sdk.DEAL_ENTRY_IN = 0
        deal = Mock(entry=0, type=0, volume=.1, magic=121, position_id=44, symbol='EURUSD', comment='HA-121')
        sdk.history_deals_get.return_value = (deal,)
        position = Mock(ticket=123, identifier=44, magic=121, comment='HA-121', symbol='EURUSD',
                        type=0, volume=.1, sl=1.09, tp=1.15, price_open=1.1)
        sdk.positions_get.return_value = (position,)
        with patch.object(bridge,'mt',sdk), patch.object(bridge,'snapshot',return_value=q), patch.dict(
                'os.environ', DEMO_EXECUTION='true', MT5_ACCOUNT_LOGIN='99', MT5_SERVER='mock'):
            for mode in (1, 2, None):
                sdk.account_info.return_value.trade_mode = mode
                with self.assertRaises(ValueError):
                    bridge.manage('EURUSD', req, self.t, True, False)
            sdk.account_info.return_value.trade_mode = 0
            position.magic = 77
            with self.assertRaises(ValueError):
                bridge.manage('EURUSD', req, self.t, True, False)
            sdk.order_send.assert_not_called()
            position.magic = 121
            deal.magic = 5
            with self.assertRaises(ValueError):
                bridge.manage('EURUSD', req, self.t, True, False)
            sdk.order_send.assert_not_called()
            deal.magic = 121
            bridge.manage('EURUSD', req, self.t, True, False)
            self.assertEqual(sdk.order_send.call_args.args[0]['tp'], 1.15)
            intent['policy'] = req['reason'] = 'time'
            bridge.manage('EURUSD', req, self.t, True, True)
            self.assertEqual(sdk.order_send.call_args.args[0]['position'], 123)
            # Gaya Mermaid: boleh merapatkan SL dan menutup, tidak boleh melonggarkan SL
            # dan alasan 'mermaid' tidak berlaku untuk kebijakan lain.
            sdk.order_send.reset_mock()
            intent['policy'], req['reason'] = 'mermaidSafe', None
            bridge.manage('EURUSD', req, self.t, True, False)
            self.assertEqual(sdk.order_send.call_args.args[0]['sl'], 1.11)
            loose = dict(req, stop=1.08)
            with self.assertRaises(ValueError):
                bridge.manage('EURUSD', loose, self.t, True, False)
            req['reason'] = 'mermaid'
            bridge.manage('EURUSD', req, self.t, True, True)
            self.assertEqual(sdk.order_send.call_args.args[0]['action'], sdk.TRADE_ACTION_DEAL)
            intent['policy'] = 'invalidation'
            sdk.order_send.reset_mock()
            with self.assertRaises(ValueError):
                bridge.manage('EURUSD', req, self.t, True, True)
            sdk.order_send.assert_not_called()

    def test_aggregates_only_fully_closed_owned_deals(self):
        def deal(side, volume):
            return Mock(entry=side, type=side, symbol='EURUSD', position_id=10, magic=11,
                        comment='HA-11', volume=volume, price=1.1, time_msc=1000+side,
                        profit=2, commission=-.2, fee=-.1, swap=0, reason=5, ticket=8)
        group = [deal(0,.1),deal(1,.04)]
        expected = dict(id=11,side=1,volume=.1,identifier=10)
        with patch.object(bridge,'mt',Mock(DEAL_ENTRY_IN=0, DEAL_ENTRY_OUT=1)):
            self.assertFalse(bridge.closure(group,expected,'EURUSD',0))
            group.append(deal(1,.06))
            self.assertAlmostEqual(bridge.closure(group,expected,'EURUSD',0)['exitPnl'],5.1)
            group[0].comment='manual'
            self.assertFalse(bridge.closure(group,expected,'EURUSD',0))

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
        # Section 60 RC4: a bounded sub-second lead is Windows clock skew.
        self.assertEqual(check(10000101)['tickAgeMs'], -1)
        self.assertEqual(check(10000101)['status'], 'CURRENT')
        self.assertEqual(check(10001100)['status'], 'CURRENT')
        self.assertEqual(check(10001101)['status'], 'FUTURE')
        self.assertEqual(check(9990099)['status'], 'STALE')
        self.assertEqual(check(10000000, None)['status'], 'NO_CLOCK')
        self.assertEqual(check(10000000, sec=9999)['status'], 'TICK_MISMATCH')
        for change in [dict(trade=10003), dict(current=9900), dict(elapsed=1),
                       dict(trade=64000,current=64000), dict(gmt=9900)]:
            self.assertEqual(check(10000000, {**c, **change})['status'], 'CLOCK_DRIFT')

    def test_section60_observed_plus_7200_offset(self):
        # Observed runtime: broker wall clock +7200 s, raw age about -7199 s,
        # normalized age a few hundred ms. Normalize exactly once.
        now = 1797614795
        raw = now+7200
        sample = dict(current=raw, trade=raw, gmt=now, sent=now-.2, received=now+.2, elapsed=.18)
        for lag, status in ((179, 'CURRENT'), (824, 'CURRENT'), (-400, 'CURRENT'),
                            (-1200, 'FUTURE'), (10001, 'STALE')):
            tick_ms = now*1000-lag+7200*1000
            tick = Mock(time=tick_ms//1000, time_msc=tick_ms)
            audit = market_clock.normalize(tick, sample, now*1000)
            self.assertEqual(audit['offsetSeconds'], 7200)
            self.assertEqual(audit['tickAgeMs'], lag)
            self.assertEqual(audit['rawAgeMs'], lag-7200*1000)
            self.assertEqual(audit['at'], tick_ms-7200*1000)
            self.assertEqual(audit['status'], status, lag)
        # Projection subtracts the measured offset once, including the new
        # visible-bar field; capture time is already UTC and is untouched.
        charts = {'H1': dict(at=(raw-7200)*1000, visibleAt=(raw-3600)*1000, capturedAt=now*1000)}
        frames = {'H1': [[(raw-7200)*1000]]}
        market_clock.project(frames, charts, 7200)
        self.assertEqual(charts['H1']['at'], (now-7200)*1000)
        self.assertEqual(charts['H1']['visibleAt'], (now-3600)*1000)
        self.assertEqual(charts['H1']['visibleRawAt'], (raw-3600)*1000)
        self.assertEqual(charts['H1']['capturedAt'], now*1000)
        self.assertEqual(frames['H1'][0][0], charts['H1']['at'])

    def test_section60_chart_line_legacy_new_and_session_gap(self):
        import struct, zlib
        def chunk(kind, data):
            return struct.pack('>I', len(data))+kind+data+struct.pack('>I', zlib.crc32(kind+data))
        raw = b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR', struct.pack('>IIBBBBB', 960, 600, 8, 6, 0, 0, 0))
        raw += chunk(b'IDAT', zlib.compress((bytes([0])+bytes(range(256))*15)*600))+chunk(b'IEND', b'')
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            for key in ('H1', 'D1'):
                (root / ('HA53_'+key+'.png')).write_bytes(raw)
            now = 1797614795
            base = 'H1|1797606000|1.07|1.07|1.07|50|0.001|verified'
            legacy = workspace.chart_line(root, 'H1', base, now)
            self.assertEqual(legacy['viewport'], 'unverified')
            self.assertNotIn('visibleAt', legacy)
            current = workspace.chart_line(root, 'H1', base+'|1797609600|'+str(now-60), now)
            self.assertEqual((current['viewport'], current['visibleAt']), ('verified', 1797609600000))
            # Monday: the forming D1 bar opens three days after Friday's close.
            friday = 1797458400
            monday = workspace.chart_line(
                root, 'D1', 'D1|'+str(friday)+'|1|1|1|50|0.001|verified|'+str(friday+3*86400)+'|'+str(now-60), now)
            self.assertEqual(monday['viewport'], 'verified')
            for bad in (base+'|1797606000|'+str(now),            # visible bar is the closed bar: scrolled
                        base+'|1797602400|'+str(now),            # older bar visible
                        base+'|1797609600|'+str(now+200),        # capture from the future
                        base+'|1797609600|'+str(now-3600-301),   # capture older than one bar
                        base+'|1797609600',                      # 9 fields
                        base.replace('verified', 'unknown')):
                with self.assertRaises(ValueError, msg=bad):
                    workspace.chart_line(root, 'H1', bad, now)

    def test_section60_probe_reports_trading_permission_read_only(self):
        # Observed live: Algo Trading off. The probe must report it without
        # touching any order function, matching runtime inspection.trading.
        import diagnostics
        sdk = Mock(__version__='fixture')
        sdk.terminal_info.return_value = Mock(connected=True, trade_allowed=False, tradeapi_disabled=False)
        sdk.account_info.return_value = Mock(login=100, server='fixture', currency='USD', trade_mode=0,
            trade_allowed=True, trade_expert=True, balance=1., equity=1., margin=0., margin_free=1.)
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
        self.assertEqual(result['tradingPermission'],
                         dict(terminal=False, tradeApi=True, account=True, expert=True))
        self.assertFalse(result['trading'])
        self.assertEqual((result['status'], result['offsetSeconds']), ('CURRENT', 7200))
        sdk.order_send.assert_not_called()
        sdk.order_check.assert_not_called()

    def test_quiet_and_expired_evidence(self):
        c = dict(current=9980, trade=10000, gmt=10000, sent=10000, received=10000.1, elapsed=.1)
        tick = Mock(time=9980, time_msc=9980000)
        self.assertEqual(market_clock.normalize(tick, c, 10000100)['cause'], 'NO_NEW_TICK')
        self.assertEqual(market_clock.normalize(tick, c, 10013000)['cause'], 'HEARTBEAT_EXPIRED')
        self.assertNotIn('cause', market_clock.normalize(tick, dict(c, trade=10008), 10000100))

    def test_timestamped_rejected_observation(self):
        with patch.object(bridge, 'mt') as sdk:
            sdk.terminal_info.return_value.connected = True
            reply = bridge.error_reply({'id': 4}, bridge.feed_error('NO_CLOCK', None, False))
            self.assertTrue(reply['at'] > 0)
            self.assertEqual(reply['code'], 'NO_CLOCK')
            self.assertTrue(reply['evidence']['connected'])
            self.assertFalse(reply['evidence']['session'])
            sdk.terminal_info.return_value.connected = False
            self.assertEqual(str(bridge.feed_error('NO_CLOCK')), 'NOT_CONNECTED')
            self.assertNotIn('private', str(bridge.error_reply({}, ValueError('private'))))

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
            mt.ACCOUNT_TRADE_MODE_REAL = 2
            mt.account_info.return_value.trade_mode = 2
            with self.assertRaisesRegex(bridge.Unavailable, 'ACCOUNT_CHANGED') as e:
                bridge.snapshot('EURUSD', self.t, True)
            self.assertEqual(e.exception.evidence, {'accountKind': 'real'})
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

    def test_trade_review_reads_closed_positions_only(self):
        from types import SimpleNamespace as D
        now = int(time.time() * 1000)
        with patch.object(bridge, 'ready', True), \
             patch.dict(bridge.os.environ, MT5_ACCOUNT_LOGIN='100', MT5_SERVER='srv'), \
             patch.object(bridge, 'mt') as mt:
            self._rates_env(mt, now)
            mt.DEAL_TYPE_BUY, mt.DEAL_TYPE_SELL, mt.DEAL_ENTRY_IN, mt.DEAL_ENTRY_OUT = 0, 1, 0, 1
            d = dict(position_id=4, commission=0., swap=0., fee=0., volume=.01, magic=0, comment='', symbol='EURUSD')
            mt.history_deals_get.return_value = [
                D(ticket=1, type=1, entry=0, time_msc=now - 7200000, price=1.06877, profit=0., **d),
                D(ticket=2, type=0, entry=1, time_msc=now - 3600000, price=1.0703, profit=-1.53, **d)]
            rows = bridge.review_trades('EURUSD', {'offsetMs': 7200000}, self.t)
            self.assertEqual([(r['source'], r['side'], r['profit']) for r in rows], [('manual', -1, -1.53)])
            self.assertEqual(rows[0]['openedAt'], now - 14400000)
            mt.order_send.assert_not_called()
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
