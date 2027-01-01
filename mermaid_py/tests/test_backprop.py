import unittest

import numpy as np

from mermaid_py import nn_numpy as nn
from mermaid_py import nn_torch
from mermaid_py.config import Config, ModelConfig, TrainConfig
from mermaid_py.train import fit

SMALL = ModelConfig(seq_len=6, d_model=8, n_heads=2, d_ff=12, n_layers=4, arch="transformer")


def setup(seed=0):
    rng = np.random.default_rng(seed)
    p = nn.init_params(SMALL, 5, seed=seed, dtype=np.float64)
    for k in p:
        p[k] = p[k] + rng.normal(size=p[k].shape) * 0.1
    return p, rng.normal(size=(4, 6, 5)), np.array([0, 1, 2, 1]), np.array([1.0, 2.0, 0.5])


class Backprop(unittest.TestCase):
    def test_gradients_match_finite_differences(self):
        """Gradien backprop manual == turunan numerik untuk setiap jenis bobot di 4 layer."""
        p, x, y, w = setup()
        logits, cache = nn.forward(p, x, SMALL)
        _, d, _ = nn.cross_entropy(logits, y, w)
        g = nn.backward(p, cache, d, SMALL)
        self.assertEqual(set(g), set(p))
        rng = np.random.default_rng(1)
        for k in p:
            for _ in range(4):
                i = tuple(rng.integers(0, s) for s in p[k].shape)
                o = p[k][i]
                p[k][i] = o + 1e-6
                a = nn.cross_entropy(nn.forward(p, x, SMALL)[0], y, w)[0]
                p[k][i] = o - 1e-6
                b = nn.cross_entropy(nn.forward(p, x, SMALL)[0], y, w)[0]
                p[k][i] = o
                num = (a - b) / 2e-6
                self.assertAlmostEqual(num, g[k][i], delta=1e-6 + 1e-4 * abs(num), msg=k)

    @unittest.skipUnless(nn_torch.available(), "PyTorch belum terpasang")
    def test_torch_autograd_matches_numpy(self):
        """loss.backward() PyTorch memberi gradien yang sama dengan backprop NumPy."""
        p, x, y, w = setup(2)
        logits, cache = nn.forward(p, x, SMALL)
        loss, d, _ = nn.cross_entropy(logits, y, w)
        g = nn.backward(p, cache, d, SMALL)
        tloss, tg = nn_torch.grads(p, x, y, SMALL, w)
        self.assertAlmostEqual(loss, tloss, places=8)
        for k in p:
            np.testing.assert_allclose(g[k], tg[k], rtol=1e-6, atol=1e-9, err_msg=k)

    def test_four_layers_and_parameter_count(self):
        p = nn.init_params(ModelConfig(arch="transformer"), 21)
        self.assertEqual(sum(1 for k in p if k.endswith(".Wq")), 4)
        self.assertTrue(50_000 <= nn.count(p) <= 200_000)

    def test_learns_pattern_that_needs_attention(self):
        """Label ditentukan oleh token lama di urutan: hanya bisa dipelajari lewat attention."""
        rng = np.random.default_rng(3)
        x = rng.normal(size=(1200, 8, 3)).astype(np.float32)
        key = x[:, 2, 0]
        y = np.where(key > 0.4, 1, np.where(key < -0.4, 2, 0))
        cfg = Config(model=ModelConfig(seq_len=8, d_model=16, n_heads=2, d_ff=32, n_layers=4, arch="transformer"),
                     train=TrainConfig(epochs=30, lr=3e-3, patience=8, batch=32))
        m = fit(x[:1000], y[:1000], cfg)
        self.assertLess(m["history"][-1]["train_loss"], m["history"][0]["train_loss"])
        acc = (nn.predict_proba(m["params"], x[1000:], cfg.model).argmax(1) == y[1000:]).mean()
        self.assertGreater(acc, 0.75)


if __name__ == "__main__":
    unittest.main()
