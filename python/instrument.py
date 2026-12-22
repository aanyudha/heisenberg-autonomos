"""Instruments the demo may trade (mirror of src/instrument.ts). A pip is ten ticks."""
import re

INSTRUMENTS = {'EURUSD': (0.0001, 2.5), 'XAUUSD': (0.1, 3.5)}
# Base currency and highest plausible price of each instrument.
LIMITS = {'EURUSD': ('EUR', 10), 'XAUUSD': ('XAU', 100000)}


def instrument(symbol):
    for name, (pip, spread) in INSTRUMENTS.items():
        if re.fullmatch(name + r'[\w.-]{0,12}', symbol or ''):
            return pip, spread * pip
    raise ValueError('UNSUPPORTED_INSTRUMENT')


def limits(symbol):
    for name, value in LIMITS.items():
        if re.fullmatch(name + r'[\w.-]{0,12}', symbol or ''):
            return value
    raise ValueError('UNSUPPORTED_INSTRUMENT')
