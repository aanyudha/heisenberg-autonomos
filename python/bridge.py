"""Restricted JSON line worker. Demo-only execution requires explicit arming."""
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


def snapshot(symbol):
    global ready
    if not ready:
        path = os.getenv("MT5_TERMINAL_PATH")
        ready = mt.initialize(*([path] if path else []), timeout=8000)
    account = mt.account_info()
    terminal = mt.terminal_info()
    if not ready or not account or not terminal or not terminal.connected:
        mt.shutdown()
        ready = False
        raise ValueError()
    if (account.trade_mode != mt.ACCOUNT_TRADE_MODE_DEMO
            or str(account.login) != os.getenv("MT5_ACCOUNT_LOGIN")
            or account.server != os.getenv("MT5_SERVER")
            or account.currency != "USD"):
        raise ValueError()
    spec = mt.symbol_info(symbol)
    tick = mt.symbol_info_tick(symbol)
    bars = mt.copy_rates_from_pos(symbol, mt.TIMEFRAME_M5, 1, 500)
    if spec.currency_base != 'EUR' or spec.currency_profit != 'USD':
        raise ValueError()
    positions = mt.positions_get()
    orders = mt.orders_get()
    if positions is None or orders is None:
        raise ValueError()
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
                        details.update(exitTag=group[0].magic,
                                       exitPnl=sum(d.profit+d.commission+d.swap+d.fee for d in group))
                    break
    return dict(at=tick.time_msc, bid=tick.bid, ask=tick.ask,
                tick=spec.trade_tick_size, value=spec.trade_tick_value_loss,
                minimum=spec.volume_min, maximum=spec.volume_max, step=spec.volume_step,
                margin=mt.order_calc_margin(mt.ORDER_TYPE_BUY, symbol, 1., tick.ask),
                distance=max(spec.trade_stops_level, spec.trade_freeze_level)*spec.point,
                bars=[[int(b['time'])*1000, float(b['open']), float(b['high']),
                       float(b['low']), float(b['close'])] for b in bars],
                demo=dict(balance=account.balance, equity=account.equity,
                          margin=account.margin, free=account.margin_free,
                          floating=account.profit, positions=len(positions),
                          pending=len(orders), **details))


def execute(symbol, intent):
    if os.getenv("DEMO_EXECUTION") != "true":
        raise ValueError()
    q = snapshot(symbol)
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
    if not (0 < loss <= .005*d['equity'] and reward >= 2*loss and 0 < margin <= d['free']/2):
        raise ValueError()
    order = dict(action=mt.TRADE_ACTION_DEAL, symbol=symbol, volume=float(qty),
                 type=kind, price=price, sl=round(sl, info.digits), tp=round(tp, info.digits),
                 deviation=2, magic=intent['id'], comment='HA-'+str(intent['id']),
                 type_time=mt.ORDER_TIME_GTC, type_filling=mt.ORDER_FILLING_FOK)
    check = mt.order_check(order)
    if not check or check.retcode != 0:
        raise ValueError()
    acct = mt.account_info()
    if (not acct or acct.trade_mode != mt.ACCOUNT_TRADE_MODE_DEMO
            or str(acct.login) != os.getenv("MT5_ACCOUNT_LOGIN")
            or acct.server != os.getenv("MT5_SERVER")
            or mt.positions_get() != () or mt.orders_get() != ()):
        raise ValueError()
    response = mt.order_send(order)
    return dict(retcode=response.retcode, order=response.order, deal=response.deal)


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


for line in sys.stdin:
    req = {}
    try:
        req = json.loads(line)
        if req['op'] == 'snapshot':
            result = snapshot(req['symbol'])
        elif req['op'] == 'demo' and ready:
            result = execute(req['symbol'], req['intent'])
        elif req['op'] in ('capture', 'focus') and ready:
            result = capture(req['op'] == 'focus')
        elif req['op'] == 'history' and ready:
            snapshot(req['symbol'])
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
    except Exception:
        print(json.dumps(dict(id=req.get('id'), error=True)), flush=True)
