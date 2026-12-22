import json
import sqlite3
import tempfile
import unittest
from pathlib import Path

import numpy as np

from mermaid_py import data, features, news
from mermaid_py.config import HOUR


def utc(*a):
    import datetime as dt
    return dt.datetime(*a, tzinfo=dt.timezone.utc).timestamp() * 1000


class News(unittest.TestCase):
    def test_broker_season(self):
        t = np.array([utc(2026, 3, 29, 0, 59), utc(2026, 3, 29, 1), utc(2026, 10, 25, 0, 59), utc(2026, 10, 25, 1)])
        np.testing.assert_array_equal(news.broker_offset(t) / HOUR, [2, 3, 3, 2])
        w = np.array([utc(2026, 1, 9, 15, 30), utc(2026, 7, 2, 15, 30)])
        np.testing.assert_array_equal(news.broker_to_utc(w), [utc(2026, 1, 9, 13, 30), utc(2026, 7, 2, 12, 30)])

    def test_features_use_the_schedule_only(self):
        at = utc(2026, 1, 9, 13)
        ev = np.array([[at - 48 * HOUR, 0], [at, 1], [at + 48 * HOUR, 1]], dtype=float)
        x = news.features(np.array([at - 12 * HOUR, at, at + 6 * HOUR, at + 60 * HOUR]), ev)
        np.testing.assert_allclose(x[:, 0], [0.5, 1, 0, 0])
        np.testing.assert_allclose(x[:, 1], [0, 0, 0.75, 0.5])
        np.testing.assert_array_equal(x[:, 4], [1, 1, 1, 0])
        self.assertFalse(news.features(np.array([at]), None).any())

    def test_load_keeps_only_complete_medium_releases(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "calendar.json"
            self.assertIsNone(news.load(p))
            e = lambda at, name, tier: dict(at=at, name=name, tier=tier, currency="USD")
            p.write_text(json.dumps(dict(version=1, events=[e(2, "ISM", "medium"), e(3, "GDP", "medium"), e(1, "NFP", "high")])))
            np.testing.assert_array_equal(news.load(p), [[1, 1], [3, 0]])
            p.write_text(json.dumps(dict(version=2, events=[])))
            self.assertRaises(ValueError, news.load, p)

    def test_model_features_include_news_and_stay_finite_without_it(self):
        fr = data.synthetic(n_h1=400, seed=1)
        bare, _, _ = features.h1_features(fr)
        fr["news"] = np.array([[fr["H1"][200, 0] + HOUR, 1], [fr["H1"][300, 0], 0]], dtype=float)
        full, _, _ = features.h1_features(fr)
        self.assertEqual(full.shape[1], len(features.NAMES))
        i = features.NAMES.index("news_to_high")
        self.assertEqual(full[200, i], 1)
        self.assertFalse(bare[:, i:].any())
        np.testing.assert_array_equal(bare[:, :i], full[:, :i])
        self.assertTrue(np.isfinite(full[features.WARMUP:]).all())

    def test_older_bars_extend_h1_from_m15(self):
        fr = data.synthetic(n_h1=400, seed=2)
        raw = {k: np.column_stack([fr[k], fr[k][:, 0]]) for k in ("H1", "M15")}
        cut = fr["H1"][200, 0]
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "history_long.db"
            con = sqlite3.connect(p)
            con.execute("CREATE TABLE bars(tf TEXT, raw INTEGER, o REAL, h REAL, l REAL, c REAL)")
            con.executemany("INSERT INTO bars VALUES('M15',?,?,?,?,?)", fr["M15"].tolist())
            con.commit()
            con.close()
            out = data.older_bars(p, {k: b[b[:, 0] >= cut] for k, b in raw.items()})
            self.assertIs(data.older_bars(Path(d) / "none.db", raw), raw)
        np.testing.assert_allclose(out["H1"], raw["H1"][1:])
        np.testing.assert_allclose(out["M15"], raw["M15"])


if __name__ == "__main__":
    unittest.main()
