"""Version 1. One EURUSD pip is 0.0001 in bid price."""
import math
import time

PIP = .0001
ASSUMPTIONS = ('spread', 'commission', 'slippage', 'latency', 'swapLong', 'swapShort', 'lot')


def number(n, low=0, high=1e8):
    return type(n) in (int, float) and low <= n <= high


def aligned(value, step):
    return abs(value / step - round(value / step)) < 1e-7


def normalize(broker, owner, symbol):
    if not isinstance(broker, dict):
        raise ValueError('NO_DEMO_CONTRACT')
    b = broker
    if (type(b.get('version')) is not int or b.get('version') != 1 or b.get('symbol') != symbol or not symbol.startswith('EURUSD')
            or b.get('currency') != 'USD' or not number(b.get('at'), 1e12, time.time()*1000)):
        raise ValueError('CONTRACT_IDENTITY')
    digits = b.get('digits')
    if type(digits) is not int or digits not in (4, 5) or b.get('point') != 10**-digits:
        raise ValueError('CONTRACT_PRECISION')
    names = dict(tick='trade_tick_size', minimum='volume_min', maximum='volume_max',
                 step='volume_step', contractSize='trade_contract_size', bid='bid', ask='ask')
    s = dict(version=1, currency='USD', symbol=symbol, scenario='owner_estimate')
    for key, field in names.items():
        if not number(b.get(field), 1e-8):
            raise ValueError('BROKER_' + field.upper())
        s[key] = b[field]
    if (s['ask'] < s['bid'] or s['ask'] > 10 or s['tick'] > PIP
            or not aligned(s['tick'], b['point'])
            or not all(aligned(s[k], s['tick']) for k in ('ask','bid'))
            or s['minimum'] > s['maximum'] or not aligned(s['minimum'], s['step'])):
        raise ValueError('CONTRACT_GRID')
    if owner is None:
        raise ValueError('NO_COST_FILE')
    if (not isinstance(owner, dict) or set(owner)-{'capitalUSD'} != set(ASSUMPTIONS) | {'version','symbol'}
            or type(owner['version']) is not int or owner['version'] != 1 or owner['symbol'] != symbol):
        raise ValueError('COST_SCHEMA')
    if 'capitalUSD' in owner:
        if not number(owner['capitalUSD'], .01):
            raise ValueError('COST_CAPITAL')
        s['capitalUSD']=owner['capitalUSD']
    for k in ASSUMPTIONS:
        if not number(owner[k], -100 if k.startswith('swap') else 0, 100):
            raise ValueError('COST_' + k.upper())
        s[k] = owner[k]
    if not s['minimum'] <= s['lot'] <= s['maximum'] or not aligned(s['lot'], s['step']):
        raise ValueError('COST_LOT')
    if not aligned(s['spread'] * PIP, s['tick']):
        raise ValueError('COST_SPREAD_GRID')
    s['swap'] = dict(long=s['swapLong'], short=s['swapShort'])
    for suffix in ('', 'Profit', 'Loss'):
        value = b.get('trade_tick_value' + ('_' + suffix.lower() if suffix else ''))
        s['tickValue'+suffix] = value if number(value, 1e-8) else None
    return s


def rollovers(start, hours, schedule):
    # H1 simulation uses (entry, exit] UTC boundaries and an explicit owner calendar.
    if not schedule:
        return hours
    hour, triple = schedule
    units = 0
    for n in range(1, hours+1):
        boundary = time.gmtime(start/1000+n*3600)
        day = (boundary.tm_wday+1) % 7
        if boundary.tm_hour == hour and day in (1,2,3,4,5):
            units += 3 if day == triple else 1
    return units


def settlement(executable_pips, side, hours, s, start=None):
    """Entry/exit already cross bid/ask exactly once. Swap is signed hourly debit."""
    swap = s['swap']
    rate = swap['long' if side > 0 else 'short'] if isinstance(swap, dict) else swap
    hours = rollovers(start, hours, s.get("schedule"))
    fees = s['commission'] + s['latency'] + s['slippage'] + rate * hours
    net = executable_pips - fees
    gross = executable_pips + s['spread']
    profit = s.get('tickValueProfit', s['tickValue'])
    loss = s.get('tickValueLoss', s['tickValue'])
    usd = None
    if profit and loss:
        def cash(pips):
            return pips * PIP / s['tick'] * s['lot'] * (profit if pips >= 0 else loss)
        usd = cash(executable_pips) + cash(-s['commission']-s['latency']-s['slippage']) + cash(-rate*hours)
    return dict(net=net, gross=gross, costs=s['spread']+fees, usd=usd)
