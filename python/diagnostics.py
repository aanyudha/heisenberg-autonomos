"""Local inspection only. No credential storage, account switching or broker writes."""
import json
import os
from terminal_session import configured_path, running_count
import struct
import sys
import time
import market_clock
import workspace


def diagnose(probe):
    result = dict(python=sys.version.split()[0], bits=struct.calcsize('P')*8,
                  isolated=sys.prefix != sys.base_prefix, desktop=False, sdk=None,
                  terminal=False, running=0, metaEditor=False, broker='not checked')
    if sys.platform != 'win32':
        result['next'] = 'MT5 requires an interactive Windows session.'
        return result
    import win32api
    import MetaTrader5 as mt
    from bridge import desktop
    path = configured_path()
    running = running_count(path)
    result.update(desktop=desktop(), sdk=mt.__version__, terminal=path.is_file(),
                  running=running, metaEditor=path.with_name('MetaEditor64.exe').is_file())
    if path.is_file():
        ver = win32api.GetFileVersionInfo(str(path), '\\')
        result['terminalBuild'] = ver['FileVersionLS'] & 65535
    if running != 1:
        result['next'] = 'Open one configured MT5 terminal in this session and sign in directly.'
        return result
    if not probe:
        result['next'] = 'Run npm run doctor -- --probe to verify the open MT5 session.'
        return result
    if not mt.initialize(str(path), timeout=12000):
        result.update(broker='unverified', ipc=mt.last_error()[0],
                      next='Check MT5 broker sign-in, account dialogs, terminal updates and the Windows session. Retry --probe.')
        return result
    try:
        t, a = mt.terminal_info(), mt.account_info()
        if not t or not t.connected or not a:
            result.update(broker='disconnected', next='Sign in directly in MT5 and check its connection indicator.')
            return result
        pinned = str(a.login) == os.getenv('MT5_ACCOUNT_LOGIN') and a.server == os.getenv('MT5_SERVER')
        result.update(broker='connected', classification={0:'demo', 1:'contest', 2:'live'}.get(a.trade_mode, 'unknown'),
                      currency=a.currency, pinned=pinned, metricsAvailable=all(
                      isinstance(v, (float, int)) for v in (a.equity, a.balance, a.margin, a.margin_free)),
                      positionsAvailable=mt.positions_get() is not None, ordersAvailable=mt.orders_get() is not None)
        # Read-only eligibility flags, the same inputs the runtime uses for
        # inspection.trading. Observation does not depend on them.
        result['tradingPermission'] = dict(
            terminal=bool(t.trade_allowed), tradeApi=not t.tradeapi_disabled,
            account=bool(a.trade_allowed), expert=bool(a.trade_expert))
        result['trading'] = all(result['tradingPermission'].values())
        symbol = os.getenv('DEFAULT_SYMBOL') or 'EURUSD'
        info = mt.symbol_info(symbol)
        clock = None
        if pinned and a.trade_mode == 0:
            try:
                _, clock = workspace.inspect(t.data_path)
            except (OSError, ValueError):
                pass
        tick = mt.symbol_info_tick(symbol)
        result.update(symbolAvailable=bool(info))
        if tick:
            result.update(market_clock.normalize(tick, clock, int(time.time()*1000)))
        result['next'] = ('Observer only. Do not enable execution.' if a.trade_mode != 0 else
                          'Verify MT5_ACCOUNT_LOGIN and MT5_SERVER locally.' if not pinned else
                          'Check HAObserver, Windows clock and fresh quotes.' if result.get('status') != 'CURRENT' else
                          'Check chart evidence in Market analysis.')
        return result
    finally:
        mt.shutdown()


if __name__ == '__main__':
    try:
        print(json.dumps(diagnose('--probe' in sys.argv)))
    except Exception:
        print(json.dumps(dict(error='Worker diagnostics failed. Run npm run setup and check Windows desktop access.')))
