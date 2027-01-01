"""Dropout hanya aktif saat latihan; percobaan tidak menyimpan model; model aktif menyimpan ensemble."""
import os
import tempfile
import unittest
from dataclasses import replace

import numpy as np

from mermaid_py import data, experiment, nn_numpy, nn_torch, pipeline
from mermaid_py.config import Config, ModelConfig, TrainConfig

CFG = Config(model=ModelConfig(seq_len=32, d_model=16, n_heads=2, d_ff=32, n_layers=2, arch="transformer"), train=TrainConfig(epochs=1))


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

    def test_pipeline_saves_mirror_ensemble_and_signal_averages(self):
        from mermaid_py import store
        from mermaid_py.config import CLASSES
        from mermaid_py.train import sequences
        frames = data.synthetic(n_h1=900, seed=3)
        cfg = replace(CFG, train=replace(CFG.train, ensemble=3, mirror=True))
        m = pipeline.train("synthetic", cfg=cfg, frames=frames, log=lambda _: None)
        self.assertEqual((m["ensemble"], m["mirror"]), (3, True))
        members, mean, std, man = store.load_members(m["id"])
        self.assertEqual(len(members), 3)
        self.assertFalse(np.allclose(members[0][next(iter(members[0]))], members[1][next(iter(members[1]))]))
        first, _, _, _ = store.load(m["id"])
        np.testing.assert_array_equal(first[next(iter(first))], members[0][next(iter(members[0]))])
        s = pipeline.signal(frames, m["id"], now_ms=int(frames["H1"][-1, 0]) + 2 * 3600000)
        from mermaid_py import features
        X, _, _ = features.h1_features(frames)
        Xs = np.clip((X - mean) / std, -6, 6).astype(np.float32)
        x = sequences(Xs, np.array([len(X) - 1]), cfg.model.seq_len)
        prob = np.mean([nn_numpy.predict_proba(p, x, cfg.model)[0] for p in members], axis=0)
        for k, c in enumerate(CLASSES):
            self.assertAlmostEqual(s["probabilities"][c], round(float(prob[k]), 4), places=4)

    def test_retrain_that_fails_gate_keeps_eligible_active_model(self):
        import json
        from pathlib import Path
        from unittest import mock
        from mermaid_py import store
        frames = data.synthetic(n_h1=900, seed=4)
        cfg = replace(CFG, train=replace(CFG.train, ensemble=1, mirror=False, promote="gate"))

        def run(ok):
            fake = lambda folds, c, model="transformer": dict(eligible=ok, reasons=[] if ok else ["uji"])
            with mock.patch.object(pipeline.evaluate, "gate", side_effect=fake):
                return pipeline.train("synthetic", cfg=cfg, frames=frames, log=lambda _: None)

        def latest():
            return json.loads((Path(self.tmp.name) / store.MODELS / "latest.json").read_text())["id"]

        first = run(False)  # belum ada model aktif: tetap dipasang
        self.assertTrue(first["activated"])
        self.assertEqual(latest(), first["id"])
        good = run(True)  # model aktif tidak lolos: yang lolos menggantikan
        self.assertTrue(good["activated"])
        self.assertEqual(latest(), good["id"])
        frames["H1"][-1, 4] += 0.0001  # data berbeda supaya id model berbeda
        bad = run(False)
        self.assertEqual((bad["activated"], bad["kept"]), (False, good["id"]))
        self.assertEqual(bad["manage"], {"skipped": True})  # pengelola aktif tidak diganti
        self.assertEqual(latest(), good["id"])
        self.assertEqual(store.load()[3]["id"], good["id"])
        self.assertEqual(store.newest()["id"], bad["id"])  # jadwal latihan ulang ikut hasil terbaru
        # 1 Jan 2027, keputusan pemilik untuk demo: promote "always" memasang hasil terbaru
        # walaupun tidak lolos, dan nilai ujinya tetap tercatat.
        frames["H1"][-1, 4] += 0.0001
        always = dict(cfg=replace(cfg, train=replace(cfg.train, promote="always")))
        fake = lambda folds, c, model="transformer": dict(eligible=False, reasons=["uji"])
        with mock.patch.object(pipeline.evaluate, "gate", side_effect=fake):
            forced = pipeline.train("synthetic", frames=frames, log=lambda _: None, **always)
        self.assertEqual((forced["activated"], forced["previous"], forced["gate"]["eligible"]), (True, good["id"], False))
        self.assertEqual(latest(), forced["id"])

    def test_single_member_model_still_loads(self):
        from mermaid_py import store
        from mermaid_py.train import Scaler
        p = nn_numpy.init_params(CFG.model, 5, seed=2)
        m = store.save(p, Scaler(np.zeros(5), np.ones(5)), dict(version=1))
        members, _, _, _ = store.load_members(m["id"])
        self.assertEqual(len(members), 1)
        self.assertEqual(set(members[0]), set(p))

    def test_experiment_writes_report_only(self):
        frames = data.synthetic(n_h1=1200, seed=5)
        backend = "torch" if nn_torch.available() else "numpy"
        names = ["biasa", "ensemble-5", "cermin"] if backend == "numpy" else ["biasa", "dropout-0.1+ensemble-5", "cermin"]
        r = experiment.run("synthetic", names=names, backend=backend, frames=frames, cfg=CFG, log=lambda _: None, seed=161)
        self.assertEqual(set(r["variants"]), set(names))
        self.assertEqual(r["seed"], 161)
        for v in r["variants"].values():
            self.assertEqual(len(v["wf_pf"]), 4)
            self.assertIn("holdout", v["calibration"])
            self.assertGreater(sum(b["n"] for b in v["calibration"]["holdout"]), 0)
            self.assertIn("berlawanan", v["early_exit"]["holdout"])
            s = v["sides"]["holdout"]
            self.assertEqual(s["buy"]["n"] + s["sell"]["n"], v["holdout_trades"])
        files = [p.relative_to(self.tmp.name).as_posix() for p in __import__("pathlib").Path(self.tmp.name).rglob("*") if p.is_file()]
        self.assertTrue(files and all(f.startswith("experiments/") for f in files), files)


class TrendFilterTest(unittest.TestCase):
    def test_filter_uses_trend_side_and_same_bars(self):
        import numpy as np
        from mermaid_py import experiment
        from mermaid_py.config import HOUR
        t = np.arange(4, dtype=np.int64) * HOUR
        ds = dict(t=t, net=np.array([[10.0, -12.0], [-8.0, 6.0], [-9.0, 7.0], [5.0, -5.0]]))
        prob = np.array([[0.2, 0.6, 0.2], [0.2, 0.5, 0.3], [0.5, 0.1, 0.4], [0.1, 0.8, 0.1]])
        trend = {HOUR: (1, True), 2 * HOUR: (-1, False), 3 * HOUR: (-1, True)}
        r = experiment.trend_filter(ds, np.arange(4), prob, trend)
        self.assertEqual(r["signals"], 3)
        self.assertEqual(r["all"]["take_all"]["n"], 3)
        self.assertAlmostEqual(r["all"]["take_all"]["pips"], 10.0 + 6.0 + 7.0)
        self.assertEqual(r["all"]["side_over_opposite"]["n"], 2)
        self.assertEqual(r["all"]["p>=0.45"]["n"], 1)
        self.assertEqual(r["room"]["take_all"]["n"], 2)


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


class MirrorTest(unittest.TestCase):
    def test_mirror_flips_direction_only(self):
        import numpy as np
        from mermaid_py import features
        frames = data.synthetic(n_h1=400, seed=4)
        X, _, _ = features.h1_features(frames)
        M = features.mirror(X)
        np.testing.assert_array_equal(features.mirror(M), X)
        i = features.NAMES.index
        np.testing.assert_array_equal(M[:, i("ret1")], -X[:, i("ret1")])
        np.testing.assert_array_equal(M[:, i("upper_wick")], X[:, i("lower_wick")])
        np.testing.assert_array_equal(M[:, i("range")], X[:, i("range")])
        np.testing.assert_array_equal(M[:, i("hour_sin")], X[:, i("hour_sin")])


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
