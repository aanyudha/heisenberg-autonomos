import os
import tempfile
import unittest

import numpy as np

from mermaid_py.config import HOUR, Config, ModelConfig, TrainConfig

CFG = Config(model=ModelConfig(seq_len=32, d_model=16, n_heads=2, d_ff=32, n_layers=4, arch="transformer"), train=TrainConfig(epochs=1))


class RunnerCycle(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.prev = os.environ.get("MERMAID_PY_DATA")
        cls.tmp = tempfile.TemporaryDirectory()
        os.environ["MERMAID_PY_DATA"] = cls.tmp.name
        from mermaid_py import data, pipeline
        cls.frames = data.synthetic(n_h1=1700, seed=11, drift=0, ar=0)
        cut = cls.frames["H1"][1500, 0]
        early = {k: v[v[:, 0] < cut] for k, v in cls.frames.items()}
        cls.manifest = pipeline.train("synthetic", cfg=CFG, frames=early, log=lambda _: None)

    @classmethod
    def tearDownClass(cls):
        if cls.prev is None:
            os.environ.pop("MERMAID_PY_DATA", None)
        else:
            os.environ["MERMAID_PY_DATA"] = cls.prev
        cls.tmp.cleanup()

    def test_logs_only_after_training_data_and_resolves_outcomes(self):
        from mermaid_py import runner
        r = runner.Runner("synthetic", auto_train=False)
        n = r.predict_new(self.frames, self.manifest)
        self.assertEqual(n, runner.BACKFILL)
        self.assertEqual(r.predict_new(self.frames, self.manifest), 0)  # tidak dobel
        preds = runner._read(runner.predictions_path(), [])
        last = self.manifest["data"]["last"] + HOUR
        self.assertTrue(all(p["decisionTime"] > last for p in preds))
        self.assertEqual(r.resolve(self.frames), sum(1 for p in preds if p["decisionTime"] <= self.frames["H1"][-7, 0] + HOUR))
        done = [p for p in runner._read(runner.predictions_path(), []) if p["outcome"]]
        self.assertTrue(done)
        for p in done:
            o = p["outcome"]
            if o["status"] == "done":
                self.assertIn(o["label"], ("BUY", "SELL", "SKIP"))
                self.assertEqual(o["pips"] is None, p["action"] == "SKIP")
                self.assertFalse(o["buyPips"] > 0 and o["sellPips"] > 0)

    def test_retrain_schedule_and_status(self):
        from mermaid_py import runner
        r = runner.Runner("synthetic", retrain_hours=24, min_new_bars=24)
        go, why = r.due(self.frames, self.manifest)
        self.assertFalse(go)
        self.assertIn("jam", why)
        old = dict(self.manifest, created=self.manifest["created"] - 25 * HOUR)
        self.assertTrue(r.due(self.frames, old)[0])
        few = {k: v for k, v in self.frames.items()}
        few["H1"] = self.frames["H1"][self.frames["H1"][:, 0] <= self.manifest["data"]["last"] + 5 * HOUR]
        self.assertFalse(r.due(few, old)[0])
        st = runner._read(runner.status_path(), {})
        self.assertIn("heartbeat", st)
        self.assertEqual(st["newBars"], int((few["H1"][:, 0] > self.manifest["data"]["last"]).sum()))

    def test_one_round_from_the_dashboard_reports_its_end(self):
        from unittest import mock
        from mermaid_py import data, runner
        r = runner.Runner("history", status_file="learn.json")
        with mock.patch.object(data, "load", return_value=self.frames), \
                mock.patch.object(r, "train") as train, mock.patch.object(r, "learn_signals") as learn:
            self.assertEqual(r.once(), 0)
        train.assert_called_once()
        learn.assert_called_once_with(self.frames, force=True)
        path = runner.data_dir() / "learn.json"
        self.assertEqual(runner._read(path, {})["state"], "done")
        with mock.patch.object(data, "load", side_effect=ValueError("NO_H1_HISTORY")):
            self.assertEqual(r.once(), 1)
        self.assertEqual(runner._read(path, {})["detail"], "NO_H1_HISTORY")


if __name__ == "__main__":
    unittest.main()
