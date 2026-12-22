"""Read-only, bounded demo evidence. Only aggregates leave this process."""
import math
from instrument import instrument


def finite(x):
    return type(x) in (float, int) and math.isfinite(x)


def aggregate(mt, deals, orders, symbol, start, end):
    positions = {}
    unknown_fee = False
    invalid = set()
    seen = set()
    fees = {getattr(mt, 'DEAL_TYPE_'+name, None) for name in
            ('COMMISSION', 'CHARGE', 'COMMISSION_DAILY', 'COMMISSION_MONTHLY')}
    for d in deals:
        trade = d.type in (mt.DEAL_TYPE_BUY, mt.DEAL_TYPE_SELL)
        if d.symbol != symbol and (d.symbol or trade):
            continue
        if not trade and d.type not in fees:
            if d.commission or d.fee:
                unknown_fee = True
            continue
        pid = d.position_id
        if not pid:
            unknown_fee |= not trade
            continue
        if (not start <= d.time_msc <= end or not d.ticket or d.ticket in seen
                or not finite(d.commission) or not finite(d.fee)):
            invalid.add(pid)
            continue
        seen.add(d.ticket)
        pos = positions.setdefault(pid, [[], 0.])
        pos[1] -= d.commission + d.fee
        if not trade:
            if not finite(d.profit):
                invalid.add(pid)
            else:
                pos[1] -= d.profit
        else:
            pos[0].append(d)

    requests = {o.ticket: o for o in orders if o.symbol == symbol and o.ticket}
    volume = cost = adverse = favorable = measured = 0.
    count = fills = 0
    for pid, (rows, debit) in positions.items():
        if pid in invalid or not rows or debit < 0:
            continue
        rows.sort(key=lambda x: (x.time_msc, x.ticket))
        side = rows[0].type
        opened = closed = 0.
        for d in rows:
            if not finite(d.volume) or d.volume <= 0:
                break
            if d.entry == mt.DEAL_ENTRY_IN and d.type == side:
                opened += d.volume
            elif d.entry == mt.DEAL_ENTRY_OUT and d.type != side:
                closed += d.volume
            else:
                break
            if closed > opened + 1e-9:
                break
        else:
            if not opened or abs(opened-closed) > 1e-9:
                continue
            cost += debit
            count += 1
            volume += opened
            for d in rows:
                o = requests.get(d.order)
                buy = d.type == mt.DEAL_TYPE_BUY
                if (not o or o.position_id != pid or o.type != (mt.ORDER_TYPE_BUY if buy else mt.ORDER_TYPE_SELL)
                        or not 0 < o.time_setup_msc <= d.time_msc <= o.time_done_msc
                        or not finite(o.volume_initial) or o.volume_initial < d.volume
                        or not finite(o.price_open) or o.price_open <= 0
                        or not finite(d.price) or d.price <= 0):
                    continue
                delta = (d.price-o.price_open)*(1 if buy else -1)/instrument(symbol)[0]*d.volume
                adverse += max(0, delta)
                favorable += max(0, -delta)
                measured += d.volume
                fills += 1
    return dict(at=end, start=start, count=count, lots=volume, fills=fills,
                commissionUSD=cost/volume if volume and not unknown_fee else None,
                adverse=adverse/measured if measured else None,
                favorable=favorable/measured if measured else None,
                complete=bool(volume and abs(measured-2*volume) < 1e-9),
                unallocated=unknown_fee)

