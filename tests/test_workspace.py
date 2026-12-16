"""Offline contract tests. The terminal library is replaced before importing bridge."""
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'python'))
with patch.dict(sys.modules, {'MetaTrader5': Mock()}):
    import bridge
    import workspace


class WorkspaceTests(unittest.TestCase):
    def setUp(self):
        self.t = json.loads(Path('workspace.json').read_text(encoding='utf8'))
        self.t.update(symbol='EURUSD', id='test')
        self.t['roles'] = {'M5': 'test'}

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
            reply.write_text(nonce+'\nM5|300|1.2|1.1|1.0|54|0.1|verified')
            import struct, zlib
            def chunk(kind, data):
                return struct.pack('>I', len(data))+kind+data+struct.pack('>I',zlib.crc32(kind+data))
            image = root / 'HA53_M5.png'
            raw = b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',960,600,8,6,0,0,0))
            raw += chunk(b'IDAT', zlib.compress((bytes([0])+bytes(range(256))*15)*600))+chunk(b'IEND',b'')
            image.write_bytes(raw)
            self.assertEqual(workspace.chart_png(image),raw)
            with patch.object(workspace.uuid, 'uuid4', return_value=Mock(hex=nonce)), patch.object(workspace.time, 'sleep'):
                result = workspace.inspect(tmp, self.t)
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

    def test_no_live_snapshot_or_chart_setup(self):
        with patch.object(bridge, 'mt') as mt:
            mt.ACCOUNT_TRADE_MODE_DEMO = 0
            mt.account_info.return_value.trade_mode = 2
            with self.assertRaisesRegex(bridge.Unavailable, 'ACCOUNT_CHANGED'):
                bridge.snapshot('EURUSD', self.t, True)
            mt.symbol_select.assert_not_called()
            mt.order_send.assert_not_called()


if __name__ == '__main__':
    unittest.main()
