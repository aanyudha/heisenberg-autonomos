"""Bounded, terminal-local interchange with the chart-only manager."""
from pathlib import Path
import time
import uuid
import base64
import math

FRAMES = ('M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1', 'W1')


def colour(value):
    return int.from_bytes(bytes.fromhex(value[1:]), 'little')


def inspect(directory, template):
    root = Path(directory) / 'MQL5' / 'Files'
    keys = list(template['roles'])
    if not keys or any(key not in FRAMES for key in keys):
        raise ValueError()
    nonce = uuid.uuid4().hex
    fields = [nonce, int(time.time()), template['symbol'], template['id'],
              template['fast'], template['slow'], template['rsi'], template['atr'],
              template['low'], template['high'], colour(template['fastColor']),
              colour(template['slowColor']), *keys]
    tmp = root / 'HA53_request.tmp'
    tmp.write_text('|'.join(map(str, fields)), encoding='ascii')
    tmp.replace(root / 'HA53_request.txt')
    for _ in range(35):
        time.sleep(.08)
        try:
            lines = (root / 'HA53_reply.txt').read_text(encoding='ascii').splitlines()
            if len(lines) != len(keys)+1 or lines[0] != nonce:
                continue
            evidence = {}
            for key, line in zip(keys, lines[1:]):
                frame, stamp, close, fast, slow, rsi, atr, status = line.split('|')
                values = list(map(float, (close, fast, slow, rsi, atr)))
                if frame != key or status not in ('prepared', 'verified') or not all(map(math.isfinite, values)):
                    raise ValueError()
                image = root / ('HA53_'+key+'.png')
                if not image.is_file() or not 100 < image.stat().st_size < 3000000:
                    raise ValueError()
                with image.open('rb') as fp:
                    if fp.read(8) != b'\x89PNG\r\n\x1a\n':
                        raise ValueError()
                evidence[key] = dict(at=int(stamp)*1000, values=values, status=status)
            return evidence
        except OSError:
            continue
    raise TimeoutError()


def screenshot(directory, key):
    if key not in FRAMES:
        raise ValueError()
    path = Path(directory) / 'MQL5' / 'Files' / ('HA53_'+key+'.png')
    if path.stat().st_size > 3000000:
        raise ValueError()
    raw = path.read_bytes()
    if not raw.startswith(b'\x89PNG\r\n\x1a\n'):
        raise ValueError()
    return base64.b64encode(raw).decode('ascii')


def collect(mt, symbol, keys):
    result = {}
    for key in keys:
        if key not in FRAMES:
            raise ValueError()
        bars = mt.copy_rates_from_pos(symbol, getattr(mt, 'TIMEFRAME_'+key), 1, 500)
        if bars is None or len(bars) < 60:
            raise ValueError()
        result[key] = [[int(b['time'])*1000, float(b['open']), float(b['high']),
                        float(b['low']), float(b['close'])] for b in bars]
    return result
