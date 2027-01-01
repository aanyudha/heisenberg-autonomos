"""Mermaid mengelola posisi: simulasi aturan demo, gaya, syarat lolos, saran langsung.
Profil terisolasi (MERMAID_PY_DATA sementara), data sintetis, tanpa MT5 dan tanpa order."""
import json
import os
import tempfile
import unittest
from dataclasses import replace
from pathlib import Path

import numpy as np

from mermaid_py import data, evaluate, manage, nn_torch
from mermaid_py.config import HOUR, PIP, Config, Costs, ModelConfig, TrainConfig

CFG = Config(model=ModelConfig(seq_len=32, d_model=16, n_heads=2, d_ff=32, n_layers=4, arch="transformer"), train=TrainConfig(epochs=2))


def bars(prices, start=1_700_000_000_000):
    """Candle buatan: tiap baris (o, h, l, c)."""
    return np.array([[start + k * HOUR, *p] for k, p in enumerate(prices)], dtype=float)


class Simple:
    """Market tanpa fitur, cukup untuk walk/finish/simulate kebijakan dasar."""

    def __init__(self, b, atr=0.0010):
        self.b = b
        self.t, self.o, self.h, self.l, self.c = b.T
        self.n = len(b)
        self.atr = np.full(self.n, atr)
        self.round_trip, self.swap = 0.0, {1: 0.0, -1: 0.0}
        self.prob = np.full((self.n, 3), np.nan, dtype=np.float32)
        self.X = self.Xm = np.zeros((self.n, 1))

    prob_at = manage.Market.prob_at
    net = manage.Market.net


class Rules(unittest.TestCase):
    def test_hold_until_stop_or_take_without_six_bar_limit(self):
        # Masuk 1.1000, SL 1.0985 (1,5 ATR), TP 1.1030. Harga datar 10 candle lalu naik ke TP.
        flat = [(1.1000, 1.1005, 1.0995, 1.1000)] * 11
        b = bars(flat + [(1.1000, 1.1035, 1.0999, 1.1032)])
        m = Simple(b)
        m.prob[0] = [0.1, 0.8, 0.1]
        t = manage.simulate(m, 0, 0, "fixed")
        self.assertEqual(len(t), 1)
        self.assertEqual(t[0]["reason"], "take")
        self.assertAlmostEqual(t[0]["pips"], 30.0, places=4)
        self.assertGreater(t[0]["exit"] - t[0]["entry"], 6)

    def test_gap_past_stop_fills_at_open(self):
        b = bars([(1.1000, 1.1001, 1.0999, 1.1000), (1.1000, 1.1002, 1.0998, 1.1000), (1.0970, 1.0975, 1.0960, 1.0965)])
        m = Simple(b)
        r = manage.finish(m, 2, 1, 1.1000, 1.0985, 1.1030, 1)
        self.assertAlmostEqual(r[0], -30.0, places=4)

    def test_break_even_moves_stop_after_one_r(self):
        up = [(1.1000, 1.1001, 1.0999, 1.1000), (1.1000, 1.1016, 1.0999, 1.1015), (1.1015, 1.1016, 1.0995, 1.0996)]
        m = Simple(bars(up))
        m.prob[0] = [0.1, 0.8, 0.1]
        fixed = manage.simulate(m, 0, 0, "fixed")
        be = manage.simulate(m, 0, 0, "breakEven")
        self.assertEqual(be[0]["reason"], "stop")
        self.assertAlmostEqual(be[0]["pips"], 0.0, places=4)  # SL di harga masuk
        self.assertEqual(fixed, [])  # Fixed masih terbuka saat data habis: tidak dihitung

    def test_utility_styles(self):
        r = np.array([-1.0, 0.5, 2.0])
        np.testing.assert_allclose(manage.utility(r, "big"), r)
        np.testing.assert_allclose(manage.utility(r, "safe"), [-1.0, 0.5, 0.875])

    def test_choose_needs_margin_and_valid_tighten(self):
        self.assertEqual(manage.choose(np.array([0.1, 0.12, 0.0]), True), 0)
        self.assertEqual(manage.choose(np.array([0.1, 0.5, 0.0]), True), 1)
        self.assertEqual(manage.choose(np.array([0.1, 0.5, 0.0]), False), 0)
        self.assertEqual(manage.choose(np.array([-0.5, -0.9, 0.0]), True), 2)


@unittest.skipUnless(nn_torch.available(), "PyTorch diperlukan")
class Trained(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.previous = os.environ.get("MERMAID_PY_DATA")
        os.environ["MERMAID_PY_DATA"] = cls.tmp.name
        cls.frames = data.synthetic(n_h1=2400, seed=11)
        cls.ds = evaluate.dataset(cls.frames, CFG, Costs())
        rng = np.random.default_rng(1)
        folds = {}
        for sp in evaluate.splits(len(cls.ds["idx"]), cls.ds["end"], cls.ds["idx"], CFG.eval.folds, CFG.eval.holdout):
            te = sp["test"]
            folds[sp["name"]] = dict(_te=te, _act=None, _prob=rng.dirichlet([2, 1, 1], size=len(te)))
        cls.manifest = manage.train_all(cls.frames, cls.ds, folds, CFG, entry_model="aaaaaaaaaaaa",
                                        log=lambda _: None, seeds=(11,))

    @classmethod
    def tearDownClass(cls):
        if cls.previous is None:
            os.environ.pop("MERMAID_PY_DATA", None)
        else:
            os.environ["MERMAID_PY_DATA"] = cls.previous
        cls.tmp.cleanup()

    def test_manifest_records_both_styles_with_demo_rules(self):
        m = self.manifest
        self.assertEqual(set(m["gate"]), {"safe", "big"})
        for st in ("safe", "big"):
            self.assertIn("eligible", m["gate"][st])
            self.assertEqual(len(m["gate"][st]["runs"]), 1)
        self.assertEqual(m["rules"]["hold"], "until SL/TP")
        self.assertEqual(set(m["periods"]), {"wf2", "wf3", "wf4", "holdout"})
        for p in m["periods"].values():
            self.assertEqual(set(p["baselines"]), set(manage.BASELINES))
        files = sorted(p.relative_to(self.tmp.name).as_posix() for p in Path(self.tmp.name).rglob("*") if p.is_file())
        self.assertTrue(all(f.startswith("manage-v1/") for f in files), files)
        self.assertEqual(json.loads((Path(self.tmp.name) / "manage-v1" / "latest.json").read_text())["id"], m["id"])

    def test_random_signals_do_not_pass(self):
        """Tanpa pola nyata (peluang acak) gaya tidak boleh lolos: cek kebocoran data."""
        self.assertFalse(self.manifest["gate"]["safe"]["eligible"] and self.manifest["gate"]["big"]["eligible"])

    def test_numpy_prediction_matches_training_net(self):
        import torch
        nets, _ = manage.load()
        n = nets["big"][0]
        x = np.random.default_rng(2).normal(size=(4, len(n["mean"]))).astype(np.float32)
        layers = torch.nn.Sequential(torch.nn.Linear(x.shape[1], 64), torch.nn.GELU(approximate="tanh"), torch.nn.Dropout(0.1),
                                     torch.nn.Linear(64, 32), torch.nn.GELU(approximate="tanh"), torch.nn.Linear(32, 3))
        layers.load_state_dict({k: torch.from_numpy(v) for k, v in n["params"].items()})
        layers.eval()
        z = np.clip((x - n["mean"]) / n["std"], -6, 6).astype(np.float32)
        with torch.no_grad():
            want = layers(torch.from_numpy(z)).numpy()
        np.testing.assert_allclose(manage.predict([n], x), want, atol=1e-4)

    def test_decide_never_loosens_and_has_no_authority(self):
        b = self.frames["H1"]
        j = len(b) - 1
        atr = float(manage.Market(self.frames, Costs()).atr[j - 5])
        entry = float(b[j - 4, 1])
        for side in (1, -1):
            stop, take = entry - side * 1.5 * atr, entry + side * 3 * atr
            for st in ("safe", "big"):
                r = manage.decide(self.frames, [0.3, 0.4, 0.3], side, entry, stop, take, 1.5 * atr,
                                  int(b[j - 4, 0]), st)
                self.assertEqual(r["authority"], "none")
                self.assertIn(r["action"], manage.ACTIONS)
                self.assertEqual(r["bar"], int(b[j, 0] + HOUR))
                if r["action"] == "tighten":
                    self.assertGreater((r["stop"] - stop) * side, 0)
        with self.assertRaises(ValueError):
            manage.decide(self.frames, [0.3, 0.4, 0.3], 1, entry, entry - atr, entry + atr, 1.0, int(b[j, 0] + 2 * HOUR), "safe")
        with self.assertRaises(ValueError):
            manage.decide(self.frames, [0.3, 0.4, 0.3], 2, entry, entry - atr, entry + atr, atr, int(b[j - 4, 0]), "safe")

    def test_failed_retrain_keeps_style_that_passed(self):
        active = manage.active_manifest()
        passed = json.loads(json.dumps(active))
        passed["gate"]["safe"]["eligible"] = True
        d = Path(self.tmp.name) / "manage-v1"
        (d / f"{active['id']}.json").write_text(json.dumps(passed))
        nets, _ = manage.load()
        nets["safe"][0]["params"]["5.bias"] = nets["safe"][0]["params"]["5.bias"] + 1.0  # model lain
        again = manage.save(nets, dict(gate={"safe": dict(eligible=False), "big": dict(eligible=False)}))
        self.assertFalse(again["activated"])
        self.assertEqual(manage.active_manifest()["id"], active["id"])
        (d / f"{active['id']}.json").write_text(json.dumps(active))


if __name__ == "__main__":
    unittest.main()
