"""Closed positions of the demo account for the owner's review (read-only).
Only per-position summaries leave this process: no tickets, logins or comments."""
import hashlib
import math


def _ok(x):
    return type(x) in (float, int) and math.isfinite(x)


def closed_positions(mt, deals, symbol, offset_ms, limit=500):
    trade = (mt.DEAL_TYPE_BUY, mt.DEAL_TYPE_SELL)
    groups = {}
    for d in deals:
        if d.symbol != symbol or d.type not in trade or not d.position_id:
            continue
        groups.setdefault(d.position_id, []).append(d)
    rows = []
    for pid, items in groups.items():
        items.sort(key=lambda x: (x.time_msc, x.ticket))
        ins = [x for x in items if x.entry == mt.DEAL_ENTRY_IN]
        outs = [x for x in items if x.entry == mt.DEAL_ENTRY_OUT]
        if not ins or not outs or len(ins) + len(outs) != len(items):
            continue
        side = ins[0].type
        if (any(x.type != side for x in ins) or any(x.type == side for x in outs)
                or not all(_ok(v) for x in items for v in (x.volume, x.price, x.profit,
                                                            x.commission, x.swap, x.fee))):
            continue
        opened, closed = sum(x.volume for x in ins), sum(x.volume for x in outs)
        if opened <= 0 or abs(opened - closed) > 1e-9:
            continue
        magic = ins[0].magic
        rows.append(dict(
            id=hashlib.sha256(str(pid).encode()).hexdigest()[:12],
            source='manual' if magic == 0 else 'auto' if str(ins[0].comment).startswith('HA-') else 'other',
            side=1 if side == mt.DEAL_TYPE_BUY else -1,
            volume=round(opened, 2),
            openedAt=ins[0].time_msc - offset_ms,
            closedAt=outs[-1].time_msc - offset_ms,
            entry=sum(x.price * x.volume for x in ins) / opened,
            exit=sum(x.price * x.volume for x in outs) / closed,
            profit=round(sum(x.profit + x.commission + x.swap + x.fee for x in items), 2),
        ))
    rows.sort(key=lambda r: r['openedAt'])
    return rows[-limit:]
