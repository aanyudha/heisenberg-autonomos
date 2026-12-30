"""Dropout hanya aktif saat latihan; ensemble hanya untuk percobaan, tidak pernah menyimpan model."""
import os
import tempfile
import unittest
from dataclasses import replace

import numpy as np

from mermaid_py import data, experiment, nn_numpy, nn_torch, pipeline
from mermaid_py.config import Config, ModelConfig, TrainConfig

CFG = Config(model=ModelConfig(seq_len=32, d_model=16, n_heads=2, d_ff=32, n_layers=2), train=TrainConfig(epochs=1))


@unittest.skipUnless(nn_torch.available(), "PyTorch tidak terpasang")
class DropoutTest(unittest.TestCase):
    def test_dropout_only_in_training(self):
        import torch
        mc = replace(CFG.model, dropout=0.5)
        p = nn_numpy.init_params(mc, 5, seed=1)
        x = np.random.default_rng(0).normal(size=(4, mc.seq_len, 5)).astype(np.float32)
        tp, xt = nn_torch.to_torch(p), torch.from_numpy(x)
        evals = [nn_torch.forward(tp, xt, mc).detach().numpy() for _ in range(2)]
        np.testing.assert_allclose(evals[0], evals[1])
        np.testing.assert_allclose(evals[0], nn_numpy.forward(p, x, mc)[0], rtol=1e-4, atol=1e-4)
        torch.manual_seed(0)
        trained = nn_torch.forward(tp, xt, mc, train=True).detach().numpy()
        self.assertFalse(np.allclose(trained, evals[0]))


class EnsembleTest(unittest.TestCase):
    def setUp(self):
        # Profil terisolasi; nilai lama dikembalikan agar tes lain tidak menulis ke data pemilik.
        self.tmp = tempfile.TemporaryDirectory()
        self.previous = os.environ.get("MERMAID_PY_DATA")
        os.environ["MERMAID_PY_DATA"] = self.tmp.name

    def tearDown(self):
        if self.previous is None:
            os.environ.pop("MERMAID_PY_DATA", None)
        else:
            os.environ["MERMAID_PY_DATA"] = self.previous
        self.tmp.cleanup()

    def test_pipeline_refuses_ensemble(self):
        with self.assertRaises(ValueError):
            pipeline.train("synthetic", cfg=replace(CFG, train=replace(CFG.train, ensemble=2)),
                           frames=data.synthetic(n_h1=900, seed=3), log=lambda _: None)

    def test_experiment_writes_report_only(self):
        frames = data.synthetic(n_h1=1200, seed=5)
        backend = "torch" if nn_torch.available() else "numpy"
        names = ["biasa", "ensemble-5"] if backend == "numpy" else ["biasa", "dropout-0.1+ensemble-5"]
        r = experiment.run("synthetic", names=names, backend=backend, frames=frames, cfg=CFG, log=lambda _: None, seed=161)
        self.assertEqual(set(r["variants"]), set(names))
        self.assertEqual(r["seed"], 161)
        for v in r["variants"].values():
            self.assertEqual(len(v["wf_pf"]), 4)
            self.assertIn("holdout", v["calibration"])
            self.assertGreater(sum(b["n"] for b in v["calibration"]["holdout"]), 0)
            self.assertIn("berlawanan", v["early_exit"]["holdout"])
        files = [p.relative_to(self.tmp.name).as_posix() for p in __import__("pathlib").Path(self.tmp.name).rglob("*") if p.is_file()]
        self.assertTrue(files and all(f.startswith("experiments/") for f in files), files)


class CalibrationTest(unittest.TestCase):
    def test_bins_compare_confidence_with_outcome(self):
        import numpy as np
        from mermaid_py import evaluate
        prob = np.array([[0.5, 0.42, 0.08], [0.2, 0.1, 0.7], [0.3, 0.65, 0.05], [0.6, 0.2, 0.2]])
        net = np.array([[5.0, -5.0], [3.0, -3.0], [4.0, -4.0], [-1.0, 1.0]])
        bins = evaluate.calibration(prob, net)
        self.assertEqual(sum(b["n"] for b in bins), 4)
        top = [b for b in bins if b["lo"] == 0.60][0]
        self.assertEqual(top["n"], 1)
        self.assertEqual(top["win"], 1.0)
        high = [b for b in bins if b["lo"] == 0.70][0]
        self.assertEqual(high["win"], 0.0)


class EarlyExitTest(unittest.TestCase):
    def test_matches_tpsl_without_signal_and_exits_on_opposite(self):
        import numpy as np
        from mermaid_py import early_exit, evaluate, labels
        from mermaid_py.config import BUY, SELL, SKIP, Config
        cfg = Config()
        frames = data.synthetic(n_h1=1500, seed=3)
        ds = evaluate.dataset(frames, cfg, data.Costs())
        b = frames["H1"]
        te = np.arange(len(ds["idx"]))
        skip = np.full(len(te), SKIP)
        for r in range(0, len(te), 37):
            i = int(ds["idx"][r])
            for side, col in ((1, 0), (-1, 1)):
                g, h, why = early_exit.simulate(b, i, side, float(ds["atr"][i]), cfg.label, {}, "berlawanan")
                self.assertAlmostEqual(g, ds["gross"][r, col])
        act = skip.copy()
        act[::5] = BUY
        act[1::5] = SELL
        out = early_exit.compare(b, ds, te, act, cfg.label)
        self.assertEqual(out["trades"], int((act != SKIP).sum()))
        self.assertAlmostEqual(out["tpsl"]["pips"], float(evaluate.metrics(act, ds["net"][te], ds["gross"][te])["pips"]))
        for rule in early_exit.RULES:
            r = out[rule]
            self.assertLessEqual(r["would_have_hit_tp"] + r["would_have_hit_sl"], r["early_exits"])
        self.assertGreaterEqual(out["skip_atau_berlawanan"]["early_exits"], out["berlawanan"]["early_exits"])


if __name__ == "__main__":
    unittest.main()
