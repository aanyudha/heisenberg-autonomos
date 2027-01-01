"""Rangkaian lengkap (penjaga + Transformer + GRU + hakim): latihan, sinyal, rekaman animasi,
tanpa bocoran masa depan. Data sintetis, profil terisolasi, tanpa jaringan, tanpa MT5."""
import json
import os
import tempfile
import unittest

import numpy as np

from mermaid_py import nn_torch

TMP = tempfile.TemporaryDirectory()


@unittest.skipUnless(nn_torch.available(), "PyTorch belum terpasang")
class Stack(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.old = {k: os.environ.get(k) for k in ("MERMAID_PY_DATA", "MERMAID_RELEASES")}
        os.environ["MERMAID_PY_DATA"] = TMP.name  # bukan data pemilik
        rel = os.path.join(TMP.name, "releases.json")
        os.environ["MERMAID_RELEASES"] = rel
        from mermaid_py import data
        cls.frames = data.synthetic(n_h1=1500, seed=3)
        t0 = int(cls.frames["H1"][200, 0])
        rows = [dict(at=t0 + k * 7 * 86_400_000, value=200 + (k % 5) * 10, prev=200 + ((k - 1) % 5) * 10)
                for k in range(12)]
        with open(rel, "w", encoding="utf-8") as f:
            json.dump({"series": {"Jobless Claims": {"rows": rows}}}, f)

    @classmethod
    def tearDownClass(cls):
        for k, v in cls.old.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v

    def test_train_signal_and_explain(self):
        from mermaid_py import explain, pipeline, stack
        from mermaid_py.config import Config, ModelConfig, TrainConfig
        cfg = Config(model=ModelConfig(seq_len=16, d_model=16, n_heads=2, d_ff=32, gru_hidden=8),
                     train=TrainConfig(epochs=1, ensemble=2))
        self.assertEqual(cfg.model.arch, "stack")
        m = pipeline.train("synthetic", cfg=cfg, frames=self.frames, backend="torch", log=lambda _: None,
                           manage_positions=False)
        self.assertEqual((m["kind"], m["arch"], m["activated"]), ("mermaid_py.stack", "stack", True))
        self.assertEqual(m["stack"]["brains"], ["transformer", "gru"])
        self.assertFalse(m["folds"]["wf1"]["judged"])  # wf1 belum punya hakim
        self.assertTrue(all(m["folds"][k]["judged"] for k in ("wf2", "wf3", "wf4", "holdout")))
        self.assertIn("gru", m["folds"]["holdout"]["brains"])
        from mermaid_py import store
        members, *_ = store.load_members(m["id"])
        t, g, extra = stack.split_members(members)
        self.assertEqual((len(t), len(g)), (2, 2))
        judges, guard, hist = stack.parts(extra)
        self.assertEqual(len(judges), stack.JUDGES)
        self.assertIn("limit", guard)
        now = int(self.frames["H1"][-1, 0]) + 7_200_000
        s = pipeline.signal(self.frames, m["id"], now_ms=now)
        self.assertEqual((s["arch"], s["authority"]), ("stack", "none"))
        self.assertAlmostEqual(sum(s["probabilities"].values()), 1, places=3)
        self.assertEqual(s["probabilities"], s["parts"]["judge"])
        if s["parts"]["guard"]["unknown"]:
            self.assertEqual(s["action"], "SKIP")
        e = explain.trace(self.frames, m["id"], now_ms=now)
        self.assertEqual((e["arch"], e["purpose"], e["authority"]), ("stack", "animation", "none"))
        self.assertEqual(set(e["nets"]), {"transformer", "gru"})
        self.assertEqual(e["probabilities"], s["probabilities"])  # sama dengan sinyal
        self.assertEqual(len(e["nets"]["gru"]["memory"]), 16)
        self.assertEqual(len(e["parts"]["judge_inputs"]["values"]), len(stack.INPUTS))

    def test_news_and_track_record_use_only_the_past(self):
        from mermaid_py import stack
        from mermaid_py.config import HOUR
        rel = stack.releases()
        at, z = rel["Jobless Claims"]
        before = stack.release_features(np.array([at[5] - 1.0]), rel)[0, 0]
        after = stack.release_features(np.array([at[5] + 1.0]), rel)[0, 0]
        self.assertAlmostEqual(before, z[4] * max(0, 1 - (at[5] - 1 - at[4]) / HOUR / stack.DECAY_H))
        self.assertAlmostEqual(after, z[5], places=4)
        end = np.arange(20, dtype=float) * 10
        pnl = np.r_[np.ones(10), -np.ones(10)]
        # pada waktu 100 hanya 10 trade pertama (semua untung) yang selesai
        self.assertEqual(stack.track(end, pnl, np.array([100.0]), 50)[0], 1.0)
        self.assertEqual(stack.track(end, pnl, np.array([50.0]), 50)[0], 0.5)  # < 10 trade: netral

    def test_numpy_judge_and_guard_match_torch(self):
        import torch
        from mermaid_py import stack
        rng = np.random.default_rng(1)
        X = rng.standard_normal((300, 7)).astype(np.float32)
        y = rng.integers(0, 3, 300)
        j = stack.fit_judge(X, y, seed=3, epochs=3)
        net = torch.nn.Sequential(torch.nn.Linear(7, 32), torch.nn.GELU(approximate="tanh"), torch.nn.Linear(32, 16),
                                  torch.nn.GELU(approximate="tanh"), torch.nn.Linear(16, 3))
        lins = [m for m in net if isinstance(m, torch.nn.Linear)]
        with torch.no_grad():
            for i, m in enumerate(lins):
                m.weight.copy_(torch.tensor(j[f"W.W{i}"].T))
                m.bias.copy_(torch.tensor(j[f"W.b{i}"]))
            ref = torch.softmax(net(torch.tensor((X - j["mu"]) / j["sd"])), -1).numpy()
        np.testing.assert_allclose(stack.judge_proba(j, X), ref, atol=1e-5)
        g = stack.fit_guard(X, seed=2, epochs=2)
        err = stack.guard_error(g, X)
        self.assertAlmostEqual(float(np.mean(err > g["limit"][0])), 1 - stack.GUARD_Q, delta=0.02)


if __name__ == "__main__":
    unittest.main()
