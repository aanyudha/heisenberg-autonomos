"""Bounded, terminal-local interchange with the chart-only manager."""
from pathlib import Path
import time
import sys
import uuid
import market_clock
import base64
import math
import hashlib
import struct
import zlib


_validated = {}


def chart_png(path):
    """Validate a bounded, non-interlaced 960x600 MT5 PNG before use."""
    if not 100 < path.stat().st_size < 3000000:
        raise ValueError()
    raw = path.read_bytes()
    # Validate all changed bytes. A timestamp alone cannot establish that
    # a cached screenshot still matches the file on disk.
    digest = hashlib.sha256(raw).digest()
    if _validated.get(path) == digest:
        return raw
    if not raw.startswith(b'\x89PNG\r\n\x1a\n'):
        raise ValueError()
    data = bytearray()
    offset = 8
    while offset + 12 <= len(raw):
        length, kind = struct.unpack_from('>I4s', raw, offset)
        end = offset + 8 + length
        if end + 4 > len(raw) or zlib.crc32(raw[offset+4:end]) != int.from_bytes(raw[end:end+4], 'big'):
            raise ValueError()
        body = raw[offset+8:end]
        if offset == 8 and (kind != b'IHDR' or body != struct.pack('>IIBBBBB', 960, 600, 8, 6, 0, 0, 0)):
            raise ValueError()
        if kind == b'IDAT':
            data.extend(body)
        offset = end + 4
        if kind == b'IEND' and not length and offset == len(raw):
            decoder = zlib.decompressobj()
            expected = (960*4+1)*600
            try:
                pixels = decoder.decompress(data, expected+1)
            except zlib.error as exc:
                raise ValueError() from exc
            if (not decoder.eof or decoder.unused_data or len(pixels) != expected
                    or max(pixels[::3841]) > 4 or len(set(pixels)) < 6):
                raise ValueError()
            if len(_validated) >= 16:
                _validated.clear()
            _validated[path] = digest
            return raw
    raise ValueError()

FRAMES = ('M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1', 'W1')


def colour(value):
    return int.from_bytes(bytes.fromhex(value[1:]), 'little')


def inspect(directory, template=None):
    root = Path(directory) / 'MQL5' / 'Files'
    # Doctor and the polling worker share one terminal mailbox. Serialize them.
    with (root / 'HA53_mailbox.lock').open('a+b') as lock:
        if sys.platform == 'win32':
            import msvcrt
            lock.seek(0)
            msvcrt.locking(lock.fileno(), msvcrt.LK_LOCK, 1)
        return exchange(root, template)


def exchange(root, template):
    keys = list(template['roles']) if template else ['CLOCK']
    if not keys or (template and any(key not in FRAMES for key in keys)):
        raise ValueError()
    nonce = uuid.uuid4().hex
    sent, started = time.time(), time.monotonic()
    fields = [nonce, int(sent), 'CLOCK'] if not template else [nonce, int(sent), template['symbol'], template['id'],
              template['fast'], template['slow'], template['rsi'], template['atr'],
              template['low'], template['high'], colour(template['fastColor']),
              colour(template['slowColor']), *keys]
    tmp = root / ('HA53_'+nonce+'.tmp')
    tmp.write_text('|'.join(map(str, fields)), encoding='ascii')
    tmp.replace(root / 'HA53_request.txt')
    for _ in range(120 if template else 35):
        time.sleep(.08)
        try:
            lines = (root / 'HA53_reply.txt').read_text(encoding='ascii').splitlines()
            if len(lines) != (len(keys)+2 if template else 2) or lines[0] != nonce:
                continue
            clock = market_clock.sample(lines[1], sent, started)
            if not template:
                return None, clock
            evidence = {}
            for key, line in zip(keys, lines[2:]):
                frame, stamp, close, fast, slow, rsi, atr, status = line.split('|')
                values = list(map(float, (close, fast, slow, rsi, atr)))
                if frame != key or status not in ('prepared', 'verified') or not all(map(math.isfinite, values)):
                    raise ValueError()
                image = root / ('HA53_'+key+'.png')
                chart_png(image)
                evidence[key] = dict(at=int(stamp)*1000, values=values, status=status)
            return evidence, clock
        except OSError:
            continue
    raise TimeoutError()


def screenshot(directory, key):
    if key not in FRAMES:
        raise ValueError()
    path = Path(directory) / 'MQL5' / 'Files' / ('HA53_'+key+'.png')
    raw = chart_png(path)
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
