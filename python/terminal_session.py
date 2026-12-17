"""Locate the configured terminal in the interactive session without starting it."""
import os
from pathlib import Path


def configured_path():
    return Path(os.getenv('MT5_TERMINAL_PATH') or 'C:/Program Files/MetaTrader 5/terminal64.exe')


def running_count(path):
    import win32api
    import win32gui
    import win32process

    pids = set()

    def find(hwnd, _):
        if win32gui.GetClassName(hwnd) != 'MetaQuotes::MetaTrader::5.00':
            return
        pid = win32process.GetWindowThreadProcessId(hwnd)[1]
        try:
            proc = win32api.OpenProcess(0x0410, False, pid)
            try:
                if Path(win32process.GetModuleFileNameEx(proc, 0)) == path:
                    pids.add(pid)
            finally:
                proc.Close()
        except OSError:
            pass

    win32gui.EnumWindows(find, None)
    return len(pids)
