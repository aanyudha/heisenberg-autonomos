"""Otak GRU (bawaan sejak 1 Jan 2027): NumPy dan PyTorch memberi peluang yang sama, latihan butuh
PyTorch, dan manifest transformer lama tetap dibaca sebagai transformer. Data sintetis, tanpa jaringan dan tanpa MT5."""
import unittest
from dataclasses import replace

import numpy as np

from mermaid_py import nn_numpy, nn_torch, train
from mermaid_py.config import Config, ModelConfig, TrainConfig


@unittest.skipUnless(nn_torch.available(), "PyTorch belum terpasang")
class Gru(unittest.TestCase):
    cfg = ModelConfig(seq_len=16, arch="gru", gru_hidden=12)

    def test_numpy_matches_torch(self):
        import torch
        p = nn_numpy.init_params(self.cfg, 5, seed=3)
        self.assertTrue(all(k.startswith(("gru.", "lnf_", "Wout", "bout")) for k in p))
        x = np.random.default_rng(1).standard_normal((7, 16, 5)).astype(np.float32)
        a = nn_numpy.predict_proba(p, x, self.cfg)
        tp = nn_torch.to_torch(p)
        b = torch.softmax(nn_torch.forward(tp, torch.from_numpy(x), self.cfg), -1).detach().numpy()
        np.testing.assert_allclose(a, b, atol=1e-5)
        self.assertAlmostEqual(float(a.sum(1).mean()), 1.0, places=5)

    def test_learns_order_dependent_pattern_and_needs_torch(self):
        # Kelas ditentukan tanda candle ke-4 dari akhir: harus diingat lewat memori.
        rng = np.random.default_rng(0)
        x = rng.standard_normal((3000, 16, 3)).astype(np.float32)
        y = np.where(x[:, -4, 0] > 0.3, 1, np.where(x[:, -4, 0] < -0.3, 2, 0)).astype(np.int64)
        cfg = Config(model=self.cfg, train=TrainConfig(epochs=15, patience=15, batch=64, lr=1e-2))
        m = train.fit(x, y, cfg, backend="torch")
        acc = (nn_numpy.predict_proba(m["params"], x[-450:], self.cfg).argmax(1) == y[-450:]).mean()
        self.assertGreater(acc, 0.7)
        with self.assertRaises(RuntimeError):
            train.fit(x, y, cfg, backend="numpy")

    def test_gru_is_default_and_old_manifests_stay_transformer(self):
        self.assertEqual(ModelConfig().arch, "stack")  # rangkaian lengkap sejak 1 Jan 2027
        c = ModelConfig(arch="transformer")
        self.assertIn("0.Wq", nn_numpy.init_params(c, 4, seed=1))
        old = Config.from_dict(replace(Config(), model=c).to_dict())
        self.assertEqual(old.model.arch, "transformer")
        d = Config().to_dict(); d["model"].pop("arch"); d["model"].pop("gru_hidden")
        self.assertEqual(Config.from_dict(d).model.arch, "transformer")  # manifest lama tanpa arch
        self.assertEqual(Config.from_dict(Config().to_dict()).model.arch, "stack")

    def test_pipeline_trains_and_serves_gru(self):
        """Latihan penuh (lipatan, ensemble, cermin) memakai GRU di PyTorch dan sinyal dibaca NumPy."""
        import os, tempfile
        from mermaid_py import data, pipeline
        with tempfile.TemporaryDirectory() as tmp:
            old = os.environ.get("MERMAID_PY_DATA")
            os.environ["MERMAID_PY_DATA"] = tmp  # profil terisolasi, bukan data pemilik
            try:
                frames = data.synthetic(n_h1=1500, seed=3)
                cfg = Config(model=ModelConfig(seq_len=16, gru_hidden=8, arch="gru"),
                             train=TrainConfig(epochs=1, ensemble=2))
                m = pipeline.train("synthetic", cfg=cfg, frames=frames, backend="torch",
                                   log=lambda _: None, manage_positions=False)
                self.assertEqual((m["arch"], m["kind"]), ("gru", "mermaid_py.gru"))
                self.assertEqual(m["ensemble"], 2)
                s = pipeline.signal(frames, m["id"], now_ms=int(frames["H1"][-1, 0]) + 7_200_000)
                self.assertAlmostEqual(sum(s["probabilities"].values()), 1, places=3)
                self.assertEqual(s["authority"], "none")
            finally:
                if old is None:
                    os.environ.pop("MERMAID_PY_DATA", None)
                else:
                    os.environ["MERMAID_PY_DATA"] = old

if __name__ == "__main__":
    unittest.main()
