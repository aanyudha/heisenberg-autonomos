"""Pip sizes and spread limits of the demo instruments. No terminal."""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'python'))
from instrument import instrument  # noqa: E402


class InstrumentTests(unittest.TestCase):
    def test_pip_and_spread_limit(self):
        self.assertEqual(instrument('EURUSD'), (0.0001, 0.0001 * 2.5))
        pip, spread = instrument('XAUUSD.m')
        self.assertEqual(pip, 0.1)
        self.assertAlmostEqual(spread, 0.35)
        self.assertRaises(ValueError, instrument, 'GBPUSD')


if __name__ == '__main__':
    unittest.main()
