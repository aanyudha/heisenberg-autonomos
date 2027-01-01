import json
import os
import tempfile
import unittest
from pathlib import Path

import numpy as np

from mermaid_py.config import HOUR, Config, ModelConfig, TrainConfig

CFG = Config(model=ModelConfig(seq_len=32, d_model=16, n_heads=2, d_ff=32, n_layers=4, arch="transformer"), train=TrainConfig(epochs=2))


def rows(h1, step=3, seed=5):
    rng = np.random.default_rng(seed)
    out = []
    for i in range(120, len(h1) - 12, step):
        at = h1[i, 0] + HOUR
        win = rng.random() < 0.3
        out.append(dict(at=at, side=int(rng.choice((1, -1))), room=bool(rng.random() < 0.2), slPips=12.0, tpPips=30.0,
                        roomPips=float(rng.uniform(-5, 60)), backPips=20.0,
                        exitAt=at + 5 * HOUR, exit="TP" if win else "SL", pips=29.2 if win else -12.8))
    return out


class Lessons(unittest.TestCase):
    def setUp(self):
        self.prev = {k: os.environ.get(k) for k in ("MERMAID_PY_DATA", "MERMAID_PY_SIGNALS")}
        self.tmp = tempfile.TemporaryDirectory()
        self.path = Path(self.tmp.name) / "signals.json"
        os.environ["MERMAID_PY_DATA"] = self.tmp.name
        os.environ["MERMAID_PY_SIGNALS"] = str(self.path)
        from mermaid_py import data
        self.frames = data.synthetic(n_h1=1700, seed=11, drift=0, ar=0)
        self.rows = rows(self.frames["H1"])

    def tearDown(self):
        for k, v in self.prev.items():
            os.environ.pop(k, None) if v is None else os.environ.__setitem__(k, v)
        self.tmp.cleanup()

    def write(self, r):
        self.path.write_text(json.dumps(dict(version=1, strategy="trend", costs={"spread": 0.5}, signals=r,
                                             spreads=[dict(spread=1.0, signals=[dict(x, pips=x["pips"] - 0.5) for x in r])])), encoding="utf-8")

    def test_uses_only_closed_candles_and_mirrors_sell(self):
        from mermaid_py import meta
        self.write(self.rows)
        s = meta.read_signals()
        ds = meta.dataset(self.frames, s, CFG)
        h1 = self.frames["H1"]
        self.assertTrue((h1[ds["idx"], 0] + HOUR <= ds["at"]).all())
        # Mengubah masa depan tidak boleh mengubah masukan sinyal lama.
        k = len(ds["at"]) // 2
        later = {n: b.copy() for n, b in self.frames.items()}
        later["H1"][ds["idx"][k] + 1:, 1:5] *= 1.01
        other = meta.dataset(later, s, CFG)
        sc = meta.Scaler(np.zeros(ds["X"].shape[1] + len(meta.TRADE)), np.ones(ds["X"].shape[1] + len(meta.TRADE)))
        r = np.arange(k + 1)
        np.testing.assert_array_equal(meta._inputs(ds, r, sc, 32), meta._inputs(other, r, sc, 32))
        i = meta.features.NAMES.index("ret1")
        np.testing.assert_array_equal(ds["mirror"][:, i], -ds["X"][:, i])

    def test_random_outcomes_do_not_pass_and_new_signals_are_judged_once(self):
        from mermaid_py import meta, runner, store
        self.write(self.rows[:-40])
        m = meta.train(self.frames, cfg=CFG, log=lambda _: None)
        self.assertFalse(m["gate"]["eligible"])
        self.assertEqual(m["config"]["model"]["n_layers"], 4)
        self.assertFalse((Path(self.tmp.name) / "models").exists())  # model utama tidak tersentuh
        r = runner.Runner("synthetic", retrain_hours=24)
        self.assertFalse(r.learn_signals(self.frames))
        self.write(self.rows)
        for _ in range(2):
            self.assertFalse(r.learn_signals(self.frames))  # model masih baru: dinilai, belum dilatih ulang
            seen = json.loads((Path(self.tmp.name) / "meta-predictions.json").read_text())
            self.assertGreater(len(seen), 0)
            self.assertLessEqual(len(seen), 40)
            self.assertTrue(all(p["at"] > m["data"]["lastExit"] for p in seen))
        self.assertEqual(store.load(folder=meta.FOLDER)[3]["id"], m["id"])

    def test_room_and_spread_lessons(self):
        from mermaid_py import meta
        r = self.rows[:3]
        r[0].update(roomPips=12.0, room=False)
        r[1].update(roomPips=45.0, room=True)
        r[2].update(roomPips=-3.0, room=True)
        self.write(r)
        s = meta.read_signals()
        ds = meta.dataset(self.frames, s, CFG)
        col = {n: ds["trade"][:, k] for k, n in enumerate(meta.TRADE)}
        np.testing.assert_allclose(col["room_ratio"], [0.4, 1.5, 2])
        np.testing.assert_allclose(col["room_open"], [0, 0, 1])
        np.testing.assert_allclose(col["spread_sl"], 0.5 / 12)
        pool = meta.merge([ds, meta.dataset(self.frames, s["cases"][0], CFG)])
        self.assertTrue((np.diff(pool["at"]) >= 0).all())
        self.assertEqual(len(pool["y"]), 6)
        got = {(x["group"], x["key"]): x["signals"] for x in meta.insights(s)}
        self.assertEqual([got["room", k] for k in ("under50", "under100", "enough", "open")], [1, 0, 1, 1])
        self.assertEqual([got["spread", k] for k in ("0.5", "1")], [3, 3])

    def test_rejects_bad_files(self):
        from mermaid_py import meta
        self.assertIsNone(meta.read_signals())
        self.write([{k: v for k, v in self.rows[0].items() if k != "roomPips"}])
        self.assertIsNone(meta.read_signals())  # file dari backtest versi lama
        bad = [dict(self.rows[0], exitAt=0)]
        self.write(bad)
        with self.assertRaises(ValueError):
            meta.read_signals()


if __name__ == "__main__":
    unittest.main()
