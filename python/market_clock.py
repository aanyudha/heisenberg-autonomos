"""MT5 broker wall seconds are encoded like Unix seconds. Never fit a quote to now."""
import time

# Keep the same bounded lead tolerance as src/time.ts. Local Windows time can
# trail the broker by a few hundred milliseconds; a larger lead stays blocked.
MAX_FUTURE_SKEW_MS = 1000


def sample(line, sent, started):
    label, current, trade, gmt, local = line.split('|')
    if label != 'clock':
        raise ValueError()
    return dict(current=int(current), trade=int(trade), gmt=int(gmt), local=int(local),
                sent=sent, received=time.time(), elapsed=time.monotonic()-started)


def normalize(tick, clock, now):
    result = dict(sample=clock, rawSeconds=tick.time, rawAt=tick.time_msc,
                  rawAgeMs=now-tick.time_msc, checkedAt=now, at=None,
                  tickAgeMs=None, status='NO_CLOCK')
    if not clock:
        return result
    c = clock
    delta = c['trade']-c['gmt']
    offset = round(delta/900)*900
    # GMT has second precision. Bound transport latency and detect wall-clock jumps.
    if not (0 <= c['elapsed'] <= 10 and
            -.25 <= c['received']-c['sent']-c['elapsed'] <= .25 and
            c['sent']-1 <= c['gmt'] <= c['received'] and
            0 <= now-c['gmt']*1000 <= 12000 and
            -43200 <= offset <= 50400 and -1 <= delta-offset <= 1 and
            -1 <= c['gmt']+offset-c['current'] <= 10):
        # Keep the existing rejection criteria. TimeCurrent can lag on
        # quiet markets even when the server/GMT pair is coherent.
        result['status'] = 'CLOCK_DRIFT'
        if not 0 <= c['elapsed'] <= 10 or now-c['gmt']*1000 > 12000:
            result['cause'] = 'HEARTBEAT_EXPIRED'
        elif (-43200 <= offset <= 50400 and abs(delta-offset) <= 1
              and -.25 <= c['received']-c['sent']-c['elapsed'] <= .25
              and c['sent']-1 <= c['gmt'] <= c['received']
              and c['gmt']+offset-c['current'] > 10):
            result['cause'] = 'NO_NEW_TICK'
        return result
    if tick.time <= 0 or tick.time_msc//1000 != tick.time:
        result['status'] = 'TICK_MISMATCH'
        return result
    at = tick.time_msc-offset*1000
    age = now-at
    result.update(offsetSeconds=offset, at=at, tickAgeMs=age,
                  status='FUTURE' if age < -MAX_FUTURE_SKEW_MS
                  else 'STALE' if age > 10000 else 'CURRENT')
    return result


def project(frames, charts, offset):
    """Use one session axis for alignment. Historical projections are not DST evidence."""
    raw = {}
    for key, rows in frames.items():
        raw[key] = [row[0] for row in rows]
        for row in rows:
            row[0] -= offset*1000
        if charts:
            chart = charts[key]
            chart['rawAt'] = chart['at']
            chart['at'] -= offset*1000
            if 'visibleAt' in chart:
                chart['visibleRawAt'] = chart['visibleAt']
                chart['visibleAt'] -= offset*1000
    return raw
