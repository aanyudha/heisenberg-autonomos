"""Restricted JSON line worker. Demo-only execution requires explicit arming."""
import workspace
import market_clock
from instrument import instrument, limits
from terminal_session import configured_path, running_count
import base64
import ctypes
import json
import datetime
import math
import os
import sys
import time


def desktop():
    if sys.platform != "win32":
        return False
    ui = ctypes.windll.user32
    ui.OpenInputDesktop.restype = ctypes.c_void_p
    handle = ui.OpenInputDesktop(0, False, 256)
    if not handle:
        return False
    try:
        return bool(ui.SwitchDesktop(ctypes.c_void_p(handle)) and ui.GetSystemMetrics(0))
    finally:
        ui.CloseDesktop(ctypes.c_void_p(handle))


if sys.argv[1:] == ["doctor"]:
    import mss
    if sys.platform == "win32":
        import MetaTrader5
    print(json.dumps(dict(python=sys.version.split()[0], desktop=desktop())))
    sys.exit()

import MetaTrader5 as mt

ready = False


class Unavailable(Exception):
    def __init__(self, code, evidence=None):
        super().__init__(code)
        self.evidence = evidence


def feed_error(code, clock=None, session=None):
    terminal = mt.terminal_info()
    if not terminal or not terminal.connected:
        return Unavailable('NOT_CONNECTED' if terminal else 'IPC_FAILURE')
    return Unavailable(code, dict(connected=True, session=session,
                                  heartbeatAt=clock['gmt']*1000 if clock else None))


def error_reply(req, exc, started=None):
    return dict(id=req.get('id') if isinstance(req, dict) else None, error=True, at=int(time.time()*1000),
                workerMs=(time.perf_counter()-started)*1000 if started is not None else None,
                code=str(exc) if isinstance(exc, Unavailable) else 'IPC_FAILURE',
                evidence=getattr(exc, 'evidence', None))


def connect(symbol, template):
    """Initialize once and re-verify demo pins. Read-only preparation for data access."""
    global ready
    if not ready:
        path = configured_path()
        if running_count(path) != 1:
            raise Unavailable('TERMINAL_REQUIRED')
        ready = mt.initialize(str(path), timeout=8000)
    if not ready:
        raise Unavailable('IPC_TIMEOUT' if mt.last_error()[0] == -10005 else 'IPC_FAILURE')
    account = mt.account_info()
    terminal = mt.terminal_info()
    if not ready or not account or not terminal or not terminal.connected:
        mt.shutdown()
        ready = False
        raise Unavailable('NOT_CONNECTED' if terminal and not terminal.connected else 'IPC_FAILURE')
    if (account.trade_mode != mt.ACCOUNT_TRADE_MODE_DEMO
            or str(account.login) != os.getenv("MT5_ACCOUNT_LOGIN")
            or account.server != os.getenv("MT5_SERVER")
            or account.currency != "USD"):
        # Only the account type leaves this process, for the dashboard label.
        kind = ('demo' if account.trade_mode == mt.ACCOUNT_TRADE_MODE_DEMO
                else 'real' if account.trade_mode == getattr(mt, 'ACCOUNT_TRADE_MODE_REAL', 2)
                else 'other')
        raise Unavailable('ACCOUNT_CHANGED', dict(accountKind=kind))
    if template['symbol'] != symbol or not mt.symbol_select(symbol, True):
        raise ValueError()
    spec = mt.symbol_info(symbol)
    if spec.currency_base != limits(symbol)[0] or spec.currency_profit != 'USD':
        raise ValueError()
    return account, terminal, spec


def research_contract(symbol, spec, tick, account, at):
    """Public contract fields only. Never export account identifiers or deal records."""
    fields = ("digits point trade_tick_size trade_tick_value trade_tick_value_profit "
              "trade_tick_value_loss trade_contract_size volume_min volume_max volume_step "
              "trade_stops_level trade_freeze_level spread spread_float swap_long swap_short "
              "swap_mode swap_rollover3days trade_exemode filling_mode order_mode trade_mode "
              "trade_calc_mode expiration_mode order_gtc_mode volume_limit").split()
    def measurement(value):
        return value if type(value) in (int, float) and math.isfinite(value) else None
    values = {key: measurement(getattr(spec, key, None)) for key in fields}
    floating = getattr(spec, 'spread_float', None)
    values['spread_float'] = floating if type(floating) is bool else None
    def public(value):
        return value.strip()[:80] if isinstance(value, str) and value.isprintable() else None
    return dict(version=1, symbol=symbol, at=at, currency=account.currency,
                broker=public(getattr(account, 'company', None)), classification='demo',
                description=public(getattr(spec, 'description', None)), pip=instrument(symbol)[0],
                bid=tick.bid, ask=tick.ask, spreadPips=round((tick.ask-tick.bid)/instrument(symbol)[0], 9),
                **values)


def review_trades(symbol, intent, template):
    """Closed positions of the last 30 days for the owner's report. Read-only."""
    from trade_review import closed_positions
    offset = intent.get('offsetMs') if isinstance(intent, dict) else None
    if type(offset) is not int or offset % 900000 or not -43200000 <= offset <= 50400000:
        raise Unavailable('NO_CLOCK')
    connect(symbol, template)
    end = datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(days=1)
    start = end - datetime.timedelta(days=31)
    deals = mt.history_deals_get(start, end)
    if deals is None or len(deals) > 20000:
        raise Unavailable('HISTORY_UNAVAILABLE')
    return closed_positions(mt, deals, symbol, offset)


def analyze_costs(symbol, template):
    from cost_history import aggregate
    connect(symbol, template)
    end = datetime.datetime.now(datetime.timezone.utc)
    start = end-datetime.timedelta(days=30)
    deals = mt.history_deals_get(start, end)
    orders = mt.history_orders_get(start, end)
    if deals is None or len(deals) > 20000 or (orders and len(orders) > 20000):
        raise Unavailable('IPC_TIMEOUT' if mt.last_error()[0] == -10005 else 'HISTORY_UNAVAILABLE')
    connect(symbol, template)
    return aggregate(mt, deals, orders or (), symbol, int(start.timestamp()*1000), int(end.timestamp()*1000))


def closure(group, expected, symbol, offset):
    entries = [x for x in group if x.entry == mt.DEAL_ENTRY_IN]
    exits = [x for x in group if x.entry == mt.DEAL_ENTRY_OUT]
    if (not entries or not exits or len(entries)+len(exits) != len(group)
            or any(x.symbol != symbol or x.position_id != entries[0].position_id for x in group)
            or any(x.magic != expected['id'] or x.comment != 'HA-'+str(x.magic)
                   or x.type != (0 if expected['side'] == 1 else 1) for x in entries)
            or any(x.type != (1 if expected['side'] == 1 else 0) for x in exits)):
        return {}
    qty = sum(x.volume for x in entries)
    if (qty <= 0 or qty > expected['volume']+1e-8 or abs(qty-sum(x.volume for x in exits)) > 1e-8
            or (expected.get('identifier') and (expected['identifier'] != entries[0].position_id
                or abs(qty-expected['volume']) > 1e-8))):
        return {}
    last = max(exits, key=lambda x: x.time_msc)
    totals = {key: sum(getattr(x, key) for x in group) for key in ('profit', 'commission', 'swap', 'fee')}
    return dict(exitTag=expected['id'], exitDeal=last.ticket, exitReason=last.reason if len({x.reason for x in exits}) == 1 else -1,
                exitAt=last.time_msc-offset*1000, rawExitAt=last.time_msc, exitMagic=last.magic,
                exitPrice=sum(x.price*x.volume for x in exits)/qty, exitPnl=sum(totals.values()),
                filled=qty, fillPrice=sum(x.price*x.volume for x in entries)/qty,
                duration=last.time_msc-min(x.time_msc for x in entries), **totals)


def snapshot(symbol, template, native, expected=None):
    started = time.perf_counter()
    account, terminal, spec = connect(symbol, template)
    connected_at = time.perf_counter()
    available = desktop()
    inspection = dict(terminal=True, connected=True, identity=True, classification='demo',
                      symbol=symbol, session=spec.trade_mode == mt.SYMBOL_TRADE_MODE_FULL,
                      desktop=available, template=template['id'], charts=None)
    clock = None
    if available:
        try:
            inspection['charts'], clock = workspace.inspect(terminal.data_path, template if native else None)
        except (OSError, ValueError):
            pass
    charts_at = time.perf_counter()
    try:
        frames = workspace.collect(mt, symbol, template['roles'])
    except (ValueError, TypeError, IndexError):
        connect(symbol, template)
        raise feed_error('BARS_UNAVAILABLE', clock, inspection['session'])
    request = time.perf_counter()
    tick = mt.symbol_info_tick(symbol)
    terminal_ms = (time.perf_counter()-request)*1000
    current = mt.account_info()
    if not current:
        raise Unavailable('IPC_FAILURE')
    if current.login != account.login or current.server != account.server or current.trade_mode != mt.ACCOUNT_TRADE_MODE_DEMO:
        raise Unavailable('ACCOUNT_CHANGED')
    if current.currency != 'USD':
        raise Unavailable('ACCOUNT_CHANGED')
    if not tick:
        raise feed_error('NO_TICK', clock, inspection['session'])
    audit = market_clock.normalize(tick, clock, int(time.time()*1000))
    # Chart preparation can consume most of the evidence lifetime. Use
    # a new nonce and a new tick, never re-date the original sample.
    if available and (audit['status'] != 'CURRENT' or audit['checkedAt']-clock['gmt']*1000 > 6000):
        try:
            _, fresh = workspace.inspect(terminal.data_path)
            latest = mt.symbol_info_tick(symbol)
            if not latest:
                raise feed_error('NO_TICK', fresh, inspection['session'])
            previous = audit
            audit = market_clock.normalize(latest, fresh, int(time.time()*1000))
            audit['previousStatus'] = previous['status']
            tick = latest
            current, terminal, spec = connect(symbol, template)
        except (OSError, ValueError):
            if audit['status'] != 'CURRENT':
                raise feed_error(audit.get('cause', audit['status']), audit.get('sample'), inspection['session'])
    if audit['at'] is None:
        raise feed_error(audit.get('cause', audit['status']), audit.get('sample'), inspection['session'])
    terminal = mt.terminal_info()
    if not terminal or not terminal.connected:
        raise Unavailable('NOT_CONNECTED' if terminal else 'IPC_FAILURE')
    inspection.update(clock=audit, bid=tick.bid, ask=tick.ask, currency=current.currency)
    inspection['barTimeBasis'] = 'session offset projection, historical DST unverified'
    raw_times = market_clock.project(frames, inspection['charts'], audit['offsetSeconds'])
    account = current
    positions, orders = mt.positions_get(), mt.orders_get()
    if positions is None or orders is None:
        raise ValueError()
    inspection['trading'] = bool(terminal.trade_allowed and not terminal.tradeapi_disabled
                                 and account.trade_allowed and account.trade_expert)
    details = dict(owned=0)
    if len(positions) == 1:
        p = positions[0]
        if p.symbol == symbol and p.comment == 'HA-'+str(p.magic):
            details.update(owned=1, tag=p.magic, ticket=p.ticket, identifier=p.identifier, opened=p.time_msc-audit["offsetSeconds"]*1000, volume=p.volume, entry=p.price_open,
                           side=1 if p.type == mt.POSITION_TYPE_BUY else -1,
                           stop=p.sl, target=p.tp)
        elif p.symbol == symbol:
            # A position the owner opened by hand: shown in the dashboard only.
            # Separate keys, so the app never treats it as its own.
            details.update(manualSide=1 if p.type == mt.POSITION_TYPE_BUY else -1, manualVolume=p.volume,
                           manualEntry=p.price_open, manualStop=p.sl, manualTarget=p.tp,
                           manualOpened=p.time_msc-audit["offsetSeconds"]*1000)
    elif expected and not positions and not orders:
        identifier = expected.get('identifier')
        if identifier:
            group = mt.history_deals_get(position=identifier)
        else:
            now = datetime.datetime.now(datetime.timezone.utc)
            deals = mt.history_deals_get(now-datetime.timedelta(days=30), now+datetime.timedelta(days=1))
            ids = {x.position_id for x in deals or () if x.symbol == symbol and x.entry == mt.DEAL_ENTRY_IN
                   and x.magic == expected['id'] and x.comment == 'HA-'+str(x.magic)}
            group = mt.history_deals_get(position=ids.pop()) if len(ids) == 1 else None
        if group:
            details.update(closure(group, expected, symbol, audit['offsetSeconds']))
        connect(symbol, template)
    margin = mt.order_calc_margin(mt.ORDER_TYPE_BUY, symbol, 1., tick.ask)
    contract = research_contract(symbol, spec, tick, current, audit["at"])
    contract.update(terminalMs=terminal_ms, connectMs=(connected_at-started)*1000,
                    chartsMs=(charts_at-connected_at)*1000, barsMs=(request-charts_at)*1000)
    def estimate(value):
        return value if type(value) in (int, float) and math.isfinite(value) and value >= 0 else None
    contract['marginBuy'] = estimate(margin)
    contract['marginSell'] = estimate(mt.order_calc_margin(mt.ORDER_TYPE_SELL, symbol, 1., tick.bid))
    contract['workerMs'] = (time.perf_counter()-started)*1000
    return dict(contract=contract, at=audit["at"], rawTimes=raw_times, bid=tick.bid, ask=tick.ask,
                tick=spec.trade_tick_size, value=spec.trade_tick_value_loss,
                minimum=spec.volume_min, maximum=spec.volume_max, step=spec.volume_step,
                margin=margin,
                distance=max(spec.trade_stops_level, spec.trade_freeze_level)*spec.point,
                bars=frames['M5'], frames=frames, inspection=inspection,
                demo=dict(balance=account.balance, equity=account.equity,
                          margin=account.margin, free=account.margin_free,
                          floating=account.profit, positions=len(positions),
                          pending=len(orders), **details))


def execute(symbol, intent, template, native):
    if os.getenv("DEMO_EXECUTION") != "true":
        raise ValueError()
    if (not native or intent['template'] != template['id']
            or set(intent['lastBars']) != set(template['roles'])):
        raise ValueError()
    q = snapshot(symbol, template, native)
    if (q['inspection']['clock']['status'] != 'CURRENT'
            or q['inspection']['charts'] is None or not q['inspection']['session']
            or not q['inspection']['trading']
            or q['demo']['equity'] < intent['equity']
            or any(q['inspection']['charts'][k]['values'] != intent['evidence'][k]
                   or q['inspection']['charts'][k]['at'] != q['frames'][k][-1][0]
                   for k in template['roles'])
            or q['bars'][-1][0] != intent['bar']
            or any(q['frames'][key][-1] != value for key, value in intent['lastBars'].items())):
        raise ValueError()
    d = q['demo']
    info = mt.symbol_info(symbol)
    if (d['positions'] or d['pending'] or intent['side'] not in (-1, 1)
            or not 0 <= time.time()*1000-intent['at'] <= 8000
            or not 0 <= time.time()*1000-q['at'] <= 8000
            or q['ask']-q['bid'] > instrument(symbol)[1] + 1e-12):
        raise ValueError()
    side = intent['side']
    price = q['ask'] if side == 1 else q['bid']
    qty, sl, tp = intent['volume'], intent['stop'], intent['target']
    kind = mt.ORDER_TYPE_BUY if side == 1 else mt.ORDER_TYPE_SELL
    if (not all(math.isfinite(v) for v in (qty, sl, tp, price))
            or not q['minimum'] <= qty <= min(q['maximum'], 1)
            or abs(price-intent['entry']) > q['tick']*.1
            or (price-sl)*side <= 0 or (tp-price)*side <= 0):
        raise ValueError()
    if (mt.account_info().margin_mode not in (0, 1, 2)
            or info.trade_exemode not in (0, 1, 2, 3) or not info.filling_mode & 1
            or not all(abs(v/unit-round(v/unit)) < 1e-7 for v, unit in
                       [(qty, q['step']), (sl, q['tick']), (tp, q['tick']), (price, q['tick'])])
            or min(abs(sl-price), abs(tp-price)) < q['distance']+q['ask']-q['bid']
            or not 0 < intent['expires']-time.time()*1000 <= 8000
            or not math.isfinite(intent['costFloor']) or intent['rr'] < 2):
        raise ValueError()
    cost = max(7+2*q['value'], intent['costFloor'])*qty
    loss = -mt.order_calc_profit(kind, symbol, qty, price, sl)+cost
    reward = mt.order_calc_profit(kind, symbol, qty, price, tp)-cost
    margin = mt.order_calc_margin(kind, symbol, qty, price)
    # The TP sits exactly on the minimum R/R. Forgive float residue, never a tick.
    if not (0 < loss <= min(intent['budget'], .005*d['equity']) and reward >= intent['rr']*loss-1e-6 and 0 < margin <= d['free']/2):
        raise ValueError()
    order = dict(action=mt.TRADE_ACTION_DEAL, symbol=symbol, volume=float(qty),
                 type=kind, price=price, sl=round(sl, info.digits), tp=round(tp, info.digits),
                 deviation=2, magic=intent['id'], comment='HA-'+str(intent['id']),
                 type_time=mt.ORDER_TIME_GTC, type_filling=mt.ORDER_FILLING_FOK)
    check = mt.order_check(order)
    if not check or check.retcode != 0:
        raise ValueError()
    latest = mt.symbol_info_tick(symbol)
    if (not latest or latest.time_msc != q['inspection']['clock']['rawAt']
            or latest.time != q['inspection']['clock']['rawSeconds'] or latest.bid != q['bid'] or latest.ask != q['ask']
            or not 0 <= time.time()*1000-intent['at'] <= 8000):
        raise ValueError()
    acct = mt.account_info()
    if (not acct or acct.trade_mode != mt.ACCOUNT_TRADE_MODE_DEMO
            or str(acct.login) != os.getenv("MT5_ACCOUNT_LOGIN")
            or acct.server != os.getenv("MT5_SERVER")
            or acct.equity < intent['equity'] or acct.margin_free < 2*margin
            or mt.positions_get() != () or mt.orders_get() != ()):
        raise ValueError()
    verify_account(intent)
    return order


def verify_account(intent):
    terminal = mt.terminal_info()
    account = mt.account_info()
    if (os.getenv('DEMO_EXECUTION') != 'true' or not terminal or not terminal.connected or not terminal.trade_allowed or terminal.tradeapi_disabled
            or not account or account.currency != 'USD' or not account.trade_allowed or not account.trade_expert
            or account.trade_mode != mt.ACCOUNT_TRADE_MODE_DEMO
            or str(account.login) != os.getenv("MT5_ACCOUNT_LOGIN") or account.server != os.getenv("MT5_SERVER")
            or time.time()*1000 >= intent['expires']):
        raise ValueError()


def owned_volume(p, symbol, margin_mode):
    # Even on a netting account a matching comment alone cannot prove
    # that the remaining lots all belong to this intent.
    if margin_mode not in (0, 1, 2):
        return False
    deals = mt.history_deals_get(position=p['identifier'])
    return bool(deals and abs(sum(x.volume for x in deals)-p['volume']) < 1e-8
                and all(x.entry == mt.DEAL_ENTRY_IN and x.magic == p['id']
                        and x.type == (0 if p['side'] == 1 else 1)
                        and x.position_id == p['identifier'] and x.symbol == symbol
                        and x.comment == 'HA-'+str(p['id']) for x in deals))


def manage(symbol, change, template, native, closing):
    if os.getenv('DEMO_EXECUTION') != 'true' or not native:
        raise ValueError()
    p = change['position']
    q = snapshot(symbol, template, native)
    d, inspection = q['demo'], q['inspection']
    if (not inspection['charts'] or inspection['clock']['status'] != 'CURRENT'
            or not inspection['session'] or not inspection['trading'] or d['pending']
            or d['positions'] != 1 or d['owned'] != 1 or d['tag'] != p['id']
            or any(p[k] != d[k] for k in ('ticket', 'identifier', 'entry', 'side', 'volume', 'stop', 'target'))
            or not d['stop'] or not d['target']):
        raise ValueError()
    side = p['side']
    price = q['bid'] if side == 1 else q['ask']
    info = mt.symbol_info(symbol)
    order = dict(symbol=symbol, position=p['ticket'], magic=p['id'], comment='HA-'+str(p['id']))
    if closing:
        # Gaya Mermaid (31 Des 2026, disetujui pemilik): boleh menutup posisinya sendiri.
        mermaid = change['reason'] == 'mermaid' and p['policy'] in ('mermaidSafe', 'mermaidBig')
        if ((not mermaid and (change['reason'] not in ('time', 'invalidation') or p['policy'] != change['reason']))
                or info.trade_exemode not in (0, 1, 2, 3) or not info.filling_mode & 1):
            raise ValueError()
        order.update(action=mt.TRADE_ACTION_DEAL, volume=float(p['volume']), price=price,
                     type=mt.ORDER_TYPE_SELL if side == 1 else mt.ORDER_TYPE_BUY,
                     deviation=2, type_filling=mt.ORDER_FILLING_FOK)
    else:
        sl = round(change['stop'], info.digits)
        if (p['policy'] not in ('breakEven', 'trailing', 'mermaidSafe', 'mermaidBig') or not math.isfinite(sl)
                or (sl-p['stop'])*side <= 0 or (price-sl)*side <= q['distance']
                or (p['target']-price)*side <= q['distance']
                or abs(sl/q['tick']-round(sl/q['tick'])) > 1e-7):
            raise ValueError()
        order.update(action=mt.TRADE_ACTION_SLTP, sl=sl, tp=p['target'])
    check = mt.order_check(order)
    positions = mt.positions_get()
    if not check or check.retcode != 0 or not positions or len(positions) != 1 or mt.orders_get() != ():
        raise ValueError()
    current = positions[0]
    if (current.ticket != p['ticket'] or current.identifier != p['identifier']
            or current.magic != p['id'] or current.comment != order['comment']
            or current.symbol != symbol or current.volume != p['volume']
            or current.sl != p['stop'] or current.tp != p['target'] or current.price_open != p['entry']
            or (current.type == mt.POSITION_TYPE_BUY) != (side == 1)):
        raise ValueError()
    if not owned_volume(p, symbol, mt.account_info().margin_mode):
        raise ValueError()
    latest = mt.symbol_info_tick(symbol)
    if (not latest or latest.bid != q['bid'] or latest.ask != q['ask']
            or latest.time_msc != inspection['clock']['rawAt']):
        raise ValueError()
    verify_account(change)
    response = mt.order_send(order)
    return dict(retcode=response.retcode, order=response.order, deal=response.deal)


def submit(symbol, intent, template, native):
    # Only a failure before order_send is positively known to be unsent.
    try:
        order = execute(symbol, intent, template, native)
    except (ValueError, TypeError, KeyError, AttributeError):
        return dict(unsent=True)
    response = mt.order_send(order)
    return dict(retcode=response.retcode, order=response.order, deal=response.deal, volume=response.volume, price=response.price)


FRAME_MINUTES = dict(D1=1440, H4=240, H1=60, M30=30, M15=15, M5=5)
MAX_PAGE = 5000


def rates(symbol, intent, template):
    """Fetch closed historical bars for one timeframe. Use the independently verified session offset from the observer."""
    connect(symbol, template)
    frame = intent.get('frame')
    if frame not in FRAME_MINUTES:
        raise ValueError()
    start, end = intent.get('from'), intent.get('to')
    period = FRAME_MINUTES[frame] * 60000
    now = int(time.time() * 1000)
    if (type(start) is not int or type(end) is not int
            or not 946684800000 <= start < end <= now + 60000
            or end - start > (MAX_PAGE - 10) * period):
        raise ValueError()
    offset = intent.get('offsetMs')
    if type(offset) is not int or offset % 900000 or not -43200000 <= offset <= 50400000:
        raise Unavailable('NO_CLOCK')
    start, end = start + offset, end + offset
    now += offset
    bars = mt.copy_rates_range(symbol, getattr(mt, 'TIMEFRAME_' + frame),
                               datetime.datetime.fromtimestamp((start + 999) // 1000, datetime.timezone.utc),
                               datetime.datetime.fromtimestamp((end - 1) / 1000, datetime.timezone.utc))
    connect(symbol, template)
    if bars is None:
        raise Unavailable('HISTORY_UNAVAILABLE')
    if len(bars) > MAX_PAGE:
        raise ValueError()
    rows, last = [], 0
    for b in bars:
        stamp = int(b['time']) * 1000
        if not start <= stamp < end:
            raise ValueError()
        if stamp + period > now:
            if stamp > now:
                raise ValueError()
            continue
        o, h, l, c = float(b['open']), float(b['high']), float(b['low']), float(b['close'])
        if (stamp - last < period or stamp % min(period, 900000)
                or not all(map(math.isfinite, (o, h, l, c)))
                or not 0 < l <= min(o, c) <= max(o, c) <= h < limits(symbol)[1]):
            raise ValueError()
        rows.append([stamp, o, h, l, c])
        last = stamp
    return rows


def capture(focus=False):
    import mss
    import mss.tools
    from pywinauto import Desktop
    if not desktop():
        raise ValueError()
    win = Desktop(backend='win32').window(class_name='MetaQuotes::MetaTrader::5.00')
    pid = mt.terminal_info().path
    import win32api
    import win32process
    proc = win32api.OpenProcess(0x0410, False, win.process_id())
    exe = win32process.GetModuleFileNameEx(proc, 0)
    if (os.path.normcase(exe) != os.path.normcase(os.path.join(pid, 'terminal64.exe'))
            or win.is_minimized()):
        raise ValueError()
    if focus:
        if win.has_style(0x08000000):
            raise ValueError()
        win.set_focus()
    if not win.is_active() or not win.is_enabled():
        raise ValueError()
    rect = win.rectangle()
    w, h = rect.width(), rect.height()
    if w < 600 or h < 480:
        raise ValueError()
    with mss.mss() as screen:
        img = screen.grab(dict(left=rect.left+w//3, top=rect.top+h//4,
                               width=min(w//2, 1200), height=min(h//3, 800)))
        if not win.is_active() or len(set(img.rgb)) < 5:
            raise ValueError()
        return base64.b64encode(mss.tools.to_png(img.rgb, img.size)).decode()


for line in (sys.stdin if __name__ == '__main__' else ()):
    req = {}
    started = time.perf_counter()
    try:
        req = json.loads(line)
        template, native = req['template'], req['native']
        if req['op'] == 'ping':
            result = 'pong'
        elif req['op'] == 'chart' and ready and native:
            current = mt.account_info()
            if (not current or current.trade_mode != mt.ACCOUNT_TRADE_MODE_DEMO
                    or current.server != os.getenv('MT5_SERVER')
                    or str(current.login) != os.getenv('MT5_ACCOUNT_LOGIN')):
                raise Unavailable('ACCOUNT_CHANGED')
            if not desktop() or not mt.terminal_info().connected:
                raise Unavailable('CHART_UNAVAILABLE')
            result = workspace.screenshot(mt.terminal_info().data_path, req['intent'])
        elif req['op'] == 'snapshot':
            result = snapshot(req['symbol'], template, native, req.get('intent'))
        elif req['op'] == 'costHistory':
            result = analyze_costs(req['symbol'], template)
        elif req['op'] == 'trades':
            result = review_trades(req['symbol'], req['intent'], template)
        elif req['op'] == 'rates':
            try:
                result = rates(req['symbol'], req['intent'], template)
            except ValueError:
                raise Unavailable('INVALID_RATES')
        elif req['op'] in ('protect', 'exit') and ready:
            result = manage(req['symbol'], req['intent'], template, native, req['op'] == 'exit')
        elif req['op'] == 'demo' and ready:
            result = submit(req['symbol'], req['intent'], template, native)
        elif req['op'] in ('capture', 'focus') and ready:
            result = capture(req['op'] == 'focus')
        elif req['op'] == 'history' and ready:
            snapshot(req['symbol'], template, native)
            end = datetime.datetime.now(datetime.timezone.utc)
            start = end-datetime.timedelta(days=30)
            result = []
            for kind, records in [('deal', mt.history_deals_get(start, end)),
                                  ('order', mt.history_orders_get(start, end))]:
                if records is None or len(records) > 2000:
                    raise ValueError()
                for record in records:
                    if record.symbol == req['symbol']:
                        result.append(dict(kind=kind, **record._asdict()))
        else:
            raise ValueError()
        print(json.dumps(dict(id=req['id'], result=result, at=int(time.time()*1000)),
                         allow_nan=False), flush=True)
    except Exception as exc:
        print(json.dumps(error_reply(req, exc, started)), flush=True)
