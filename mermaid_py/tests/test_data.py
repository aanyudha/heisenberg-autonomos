import unittest

import numpy as np

from mermaid_py import data, evaluate, features, labels
from mermaid_py.config import BUY, HOUR, PIP, SELL, SKIP, Costs, LabelConfig


def bars(rows, start=1_704_096_000_000):
    return np.array([[start + i * HOUR, *r] for i, r in enumerate(rows)], dtype=float)


class Labels(unittest.TestCase):
    cfg = LabelConfig(stop_atr=1.0, reward_r=2.0, horizon=3, cost_pips=1.5)
    flat = [1.1, 1.1005, 1.0995, 1.1]

    def run1(self, path):
        b = bars([self.flat] + path)
        return labels.simulate(b, 0, 1, 10 * PIP, self.cfg), labels.simulate(b, 0, -1, 10 * PIP, self.cfg)

    def test_take_profit_buy(self):
        (g, k, r), (gs, _, rs) = self.run1([[1.1, 1.1025, 1.0995, 1.1020], [1.1020, 1.1030, 1.1015, 1.1025], self.flat])
        self.assertEqual((r, k), ("take", 1))
        self.assertAlmostEqual(g, 20)
        self.assertEqual(rs, "stop")
        self.assertAlmostEqual(gs, -10)

    def test_stop_first_when_bar_touches_both(self):
        (g, _, r), _ = self.run1([[1.1, 1.1025, 1.0985, 1.1], self.flat, self.flat])
        self.assertEqual(r, "stop")
        self.assertAlmostEqual(g, -10)

    def test_timeout_and_gap(self):
        (g, k, r), _ = self.run1([[1.1, 1.1005, 1.0995, 1.1003]] * 3)
        self.assertEqual((r, k), ("time", 3))
        self.assertAlmostEqual(g, 3)
        (g, _, r), _ = self.run1([[1.1, 1.1005, 1.0995, 1.1], [1.0980, 1.0985, 1.0975, 1.0980], self.flat])
        self.assertEqual(r, "gap")
        self.assertAlmostEqual(g, -20)

    def test_labels_costs_and_session_gap(self):
        b = bars([self.flat] * 4 + [[1.1, 1.1025, 1.0995, 1.1020]] + [self.flat] * 5)
        b[8:, 0] += 48 * HOUR  # jeda akhir pekan
        atr = np.full(len(b), 10 * PIP)
        out = labels.outcomes(b, atr, np.ones(len(b), bool), self.cfg)
        self.assertNotIn(6, out["idx"])  # jalur 6 -> 9 melewati jeda
        y = labels.label(out, self.cfg)
        self.assertEqual(y[list(out["idx"]).index(3)], BUY)
        net = labels.net(out, Costs(spread=0.5, commission=0, slippage=0.1, latency=0.2, swap_long=0.1))
        r = list(out["idx"]).index(3)
        self.assertAlmostEqual(net[r, 0], 20 - 0.8 - 0.1 * out["hours"][r, 0])
        self.assertTrue(set(y) <= {BUY, SELL, SKIP})


class Features(unittest.TestCase):
    def test_no_lookahead(self):
        fr = data.synthetic(n_h1=400, seed=1)
        X, _, _ = features.h1_features(fr)
        cut = 300
        t = fr["H1"][cut, 0] + HOUR
        changed = {k: v.copy() for k, v in fr.items()}
        for k, v in changed.items():
            future = v[:, 0] + {"M5": 5, "M15": 15, "M30": 30, "H1": 60, "H4": 240, "D1": 1440}[k] * 60_000 > t
            v[future, 1:] *= 1.05
        X2, _, _ = features.h1_features(changed)
        np.testing.assert_allclose(X[: cut + 1], X2[: cut + 1])
        self.assertFalse(np.allclose(X[cut + 1:], X2[cut + 1:]))

    def test_shapes_and_frames(self):
        fr = data.synthetic(n_h1=900, seed=2)
        X, atr, valid = features.h1_features(fr)
        self.assertEqual(X.shape, (len(fr["H1"]), len(features.NAMES)))
        self.assertTrue(np.isfinite(X).all())
        self.assertTrue(X[valid, features.NAMES.index("m5_ok")].all())
        self.assertGreater(X[valid, features.NAMES.index("d1_ok")].mean(), 0.3)


class Splits(unittest.TestCase):
    def test_purge_and_holdout_untouched(self):
        n = 1000
        idx = np.arange(200, 200 + n)
        end = idx + 6
        sp = evaluate.splits(n, end, idx, 4, 0.2)
        self.assertEqual([s["name"] for s in sp], ["wf1", "wf2", "wf3", "wf4", "holdout"])
        for s in sp:
            self.assertTrue((end[s["train"]] < idx[s["test"][0]]).all())
            self.assertLess(s["train"].max(), s["test"].min())
        for s in sp[:-1]:
            self.assertLess(s["test"].max(), 800)
        self.assertEqual(sp[-1]["test"][0], 800)

class LiveCandles(unittest.TestCase):
    """history.db berhenti di Jumat; observed.json membawa candle Senin."""

    def build(self, tmp, change=None, start=0):
        import json, os, sqlite3, time
        from pathlib import Path
        off = 7_200_000
        fri = 1_797_552_000_000  # Jumat 2026-12-18 00:00 UTC
        times = [fri + i * HOUR for i in range(10)] + [fri + 72 * HOUR + i * HOUR for i in range(3)]
        rows = [[t, 1.1, 1.2, 1.0, 1.1 + i / 1e4, t + off] for i, t in enumerate(times)]
        db = Path(tmp) / "history.db"
        con = sqlite3.connect(db)
        con.execute("CREATE TABLE bars(tf TEXT, raw INTEGER, o REAL, h REAL, l REAL, c REAL, PRIMARY KEY(tf, raw))")
        con.execute("CREATE TABLE projection(id INTEGER PRIMARY KEY, offsetMs INTEGER)")
        con.execute("INSERT INTO projection VALUES(1,?)", (off,))
        con.executemany("INSERT INTO bars VALUES('H1',?,?,?,?,?)", [(r[5], *r[1:5]) for r in rows[:8]])
        con.commit()
        con.close()
        seen = [list(r) for r in rows[start:]]
        if change:
            change(seen)
        obs = Path(tmp) / "observed.json"
        obs.write_text(json.dumps({"H1": seen}), encoding="utf-8")
        old = time.time() - 60
        os.utime(obs, (old, old))
        return db, times

    def test_appends_new_closed_candles_and_rejects_conflicts(self):
        import tempfile
        from mermaid_py import data
        with tempfile.TemporaryDirectory() as tmp:
            db, times = self.build(tmp)
            h1 = data.load_history(db)["H1"]
            self.assertEqual([int(t) for t in h1[:, 0]], times)
            self.assertEqual(h1.shape[1], 5)
        with tempfile.TemporaryDirectory() as tmp:
            def bad(rows):
                rows[2][4] = 1.15
            db, _ = self.build(tmp, bad)
            with self.assertRaisesRegex(ValueError, "CONFLICTING_CANDLE"):
                data.load_history(db)
        with tempfile.TemporaryDirectory() as tmp:
            db, _ = self.build(tmp, start=9)
            with self.assertRaisesRegex(ValueError, "OBSERVED_GAP"):
                data.load_history(db)
        with tempfile.TemporaryDirectory() as tmp:
            db, times = self.build(tmp)
            (db.parent / "observed.json").unlink()
            self.assertEqual(len(data.load_history(db)["H1"]), 8)


if __name__ == "__main__":
    unittest.main()
