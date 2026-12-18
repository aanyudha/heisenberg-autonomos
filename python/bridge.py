"""Restricted JSON line worker. Demo-only execution requires explicit arming."""
import workspace
import market_clock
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
    pass


def connect(symbol, template):
    """Initialize once and re-verify demo pins. Read-only preparation for data access."""
    global ready
    if not ready:
        path = configured_path()
        if running_count(path) != 1:
            raise Unavailable('TERMINAL_REQUIRED')
        ready = mt.initialize(str(path), timeout=8000)
    if not ready:
        raise Unavailable('IPC_TIMEOUT' if mt.last_error()[0] == -10005 else 'NOT_CONNECTED')
    account = mt.account_info()
    terminal = mt.terminal_info()
    if not ready or not account or not terminal or not terminal.connected:
        mt.shutdown()
        ready = False
        raise Unavailable('NOT_CONNECTED')
    if (account.trade_mode != mt.ACCOUNT_TRADE_MODE_DEMO
            or str(account.login) != os.getenv("MT5_ACCOUNT_LOGIN")
            or account.server != os.getenv("MT5_SERVER")
            or account.currency != "USD"):
        raise Unavailable('ACCOUNT_CHANGED')
    if template['symbol'] != symbol or not mt.symbol_select(symbol, True):
        raise ValueError()
    spec = mt.symbol_info(symbol)
    if spec.currency_base != 'EUR' or spec.currency_profit != 'USD':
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
                description=public(getattr(spec, 'description', None)), pip=.0001,
                bid=tick.bid, ask=tick.ask, spreadPips=round((tick.ask-tick.bid)*10000, 9),
                **values)


def analyze_costs(symbol, template):
    from cost_history import aggregate
    connect(symbol, template)
    end = datetime.datetime.now(datetime.timezone.utc)
    start = end-datetime.timedelta(days=30)
    deals = mt.history_deals_get(start, end)
    orders = mt.history_orders_get(start, end)
    if deals is None or len(deals) > 20000 or (orders and len(orders) > 20000):
        raise Unavailable('HISTORY_UNAVAILABLE')
    connect(symbol, template)
    return aggregate(mt, deals, orders or (), symbol, int(start.timestamp()*1000), int(end.timestamp()*1000))


def snapshot(symbol, template, native):
    started = time.perf_counter()
    account, terminal, spec = connect(symbol, template)
    tick = mt.symbol_info_tick(symbol)
    positions = mt.positions_get()
    orders = mt.orders_get()
    if positions is None or orders is None:
        raise ValueError()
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
    frames = workspace.collect(mt, symbol, template['roles'])
    request = time.perf_counter()
    tick = mt.symbol_info_tick(symbol)
    terminal_ms = (time.perf_counter()-request)*1000
    current = mt.account_info()
    if not current or current.login != account.login or current.server != account.server or current.trade_mode != mt.ACCOUNT_TRADE_MODE_DEMO:
        raise ValueError()
    if current.currency != 'USD':
        raise Unavailable('ACCOUNT_CHANGED')
    if not tick:
        raise Unavailable('NO_TICK')
    audit = market_clock.normalize(tick, clock, int(time.time()*1000))
    if audit['at'] is None:
        raise Unavailable(audit['status'])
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
        if p.symbol == symbol and p.comment.startswith('HA-'):
            details.update(owned=1, tag=p.magic, volume=p.volume, entry=p.price_open,
                           side=1 if p.type == mt.POSITION_TYPE_BUY else -1,
                           stop=p.sl, target=p.tp)
    elif os.getenv("DEMO_EXECUTION") == "true" and not positions:
        now = datetime.datetime.now(datetime.timezone.utc)
        deals = mt.history_deals_get(now-datetime.timedelta(days=30), now)
        if deals:
            for deal in reversed(deals):
                if deal.symbol == symbol and deal.entry == mt.DEAL_ENTRY_OUT:
                    group = mt.history_deals_get(position=deal.position_id)
                    if group and len(group) == 2 and group[0].comment.startswith('HA-'):
                        details.update(exitTag=group[0].magic, exitReason=deal.reason, exitPrice=deal.price,
                                       exitAt=deal.time_msc, exitDeal=deal.ticket,
                                       exitPnl=sum(d.profit+d.commission+d.swap+d.fee for d in group))
                    break
    margin = mt.order_calc_margin(mt.ORDER_TYPE_BUY, symbol, 1., tick.ask)
    contract = research_contract(symbol, spec, tick, current, audit["at"])
    contract['terminalMs'] = terminal_ms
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
            or q['ask']-q['bid'] > .00025):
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
    cost = (7+2*q['value'])*qty
    loss = -mt.order_calc_profit(kind, symbol, qty, price, sl)+cost
    reward = mt.order_calc_profit(kind, symbol, qty, price, tp)-cost
    margin = mt.order_calc_margin(kind, symbol, qty, price)
    if not (0 < loss <= min(intent['budget'], .005*d['equity']) and reward >= intent['rr']*loss and 0 < margin <= d['free']/2):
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
    return order


def submit(symbol, intent, template, native):
    # Only a failure before order_send is positively known to be unsent.
    try:
        order = execute(symbol, intent, template, native)
    except (ValueError, TypeError, KeyError, AttributeError):
        return dict(unsent=True)
    response = mt.order_send(order)
    return dict(retcode=response.retcode, order=response.order, deal=response.deal)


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
                or not 0 < l <= min(o, c) <= max(o, c) <= h < 10):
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
            result = snapshot(req['symbol'], template, native)
        elif req['op'] == 'costHistory':
            result = analyze_costs(req['symbol'], template)
        elif req['op'] == 'rates':
            try:
                result = rates(req['symbol'], req['intent'], template)
            except ValueError:
                raise Unavailable('INVALID_RATES')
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
    except Unavailable as exc:
        print(json.dumps(dict(id=req.get('id'), error=True, code=str(exc))), flush=True)
    except Exception:
        print(json.dumps(dict(id=req.get('id'), error=True)), flush=True)
