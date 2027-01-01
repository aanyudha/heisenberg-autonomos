import json
import os
import tempfile
import threading
import unittest
import urllib.request
from pathlib import Path

from mermaid_py.config import Config, ModelConfig, TrainConfig

TMP = tempfile.TemporaryDirectory()
os.environ["MERMAID_PY_DATA"] = TMP.name  # profil terisolasi, bukan data pemilik

from mermaid_py import api, data, pipeline, store  # noqa: E402

CFG = Config(model=ModelConfig(seq_len=32, d_model=16, n_heads=2, d_ff=32, n_layers=4), train=TrainConfig(epochs=2))


class Pipeline(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.frames = data.synthetic(n_h1=1800, seed=7, drift=0, ar=0)  # random walk murni
        cls.manifest = pipeline.train("synthetic", cfg=CFG, frames=cls.frames, log=lambda _: None)

    def test_numpy_backend_keeps_transformer(self):
        """Rangkaian bawaan butuh PyTorch; backend NumPy tetap melatih transformer seperti sebelumnya."""
        self.assertEqual(self.manifest["arch"], "transformer")
        self.assertEqual(self.manifest["config"]["model"]["arch"], "transformer")

    def test_random_walk_is_not_eligible(self):
        """Tanpa pola nyata, gerbang PF > 1 harus menolak (cek kebocoran data)."""
        g = self.manifest["gate"]
        self.assertFalse(g["eligible"])
        self.assertTrue(g["reasons"])
        self.assertIn("boosting", self.manifest["folds"]["holdout"])

    def test_model_files_and_integrity(self):
        self.assertTrue(str(store.models_dir()).startswith(TMP.name))
        params, mean, std, m = store.load()
        self.assertEqual(m["id"], self.manifest["id"])
        self.assertEqual(m["config"]["model"]["n_layers"], 4)
        path = store.models_dir() / f"{m['id']}.npz"
        raw = path.read_bytes()
        try:
            path.write_bytes(raw[:-1] + bytes([raw[-1] ^ 1]))
            with self.assertRaises(ValueError):
                store.load()
        finally:
            path.write_bytes(raw)

    def test_signal_is_shadow_only(self):
        s = pipeline.signal(self.frames)
        self.assertEqual((s["mode"], s["authority"]), ("shadow", "none"))
        self.assertAlmostEqual(sum(s["probabilities"].values()), 1, places=3)
        self.assertFalse(s["actionable"])  # model tidak lolos gerbang

    def test_local_api(self):
        with self.assertRaises(ValueError):
            api.make_server(api.Service("synthetic"), "0.0.0.0", 0)
        srv = api.make_server(api.Service("synthetic"), "127.0.0.1", 0)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        # A second serve on the same port must fail instead of sharing it.
        with self.assertRaises(OSError):
            api.make_server(api.Service("synthetic"), "127.0.0.1", srv.server_address[1])
        base = f"http://127.0.0.1:{srv.server_address[1]}"
        try:
            health = json.load(urllib.request.urlopen(base + "/health", timeout=10))
            self.assertEqual(health["authority"], "none")
            sig = json.load(urllib.request.urlopen(base + "/signal", timeout=120))
            self.assertIn(sig["action"], ("BUY", "SELL", "SKIP"))
            # Pengelola posisi ikut dilatih bersama model sinyal; sarannya tanpa wewenang order.
            self.assertIn("manage", self.manifest)
            b = data.load("synthetic")["H1"]
            q = f"side=1&entry={b[-5, 1]}&stop={b[-5, 1] - 0.003}&take={b[-5, 1] + 0.006}&risk=0.003&opened={int(b[-5, 0])}"
            if "error" in self.manifest["manage"]:
                # Data acak kecil bisa memberi terlalu sedikit posisi: pengelola tidak dilatih
                # dan serve menjawab 503 tanpa saran (tes manage.py melatihnya penuh).
                self.assertIn("TOO_FEW_STATES", self.manifest["manage"]["error"])
                for path in ("/manager", "/manage?" + q + "&style=safe"):
                    with self.assertRaises(urllib.error.HTTPError) as e:
                        urllib.request.urlopen(base + path, timeout=60)
                    self.assertEqual(e.exception.code, 503)
                    e.exception.close()
            else:
                man = json.load(urllib.request.urlopen(base + "/manager", timeout=10))
                self.assertEqual((man["authority"], set(man["gate"])), ("none", {"safe", "big"}))
                adv = json.load(urllib.request.urlopen(base + "/manage?" + q + "&style=safe", timeout=120))
                self.assertEqual(adv["authority"], "none")
                self.assertIn(adv["action"], ("hold", "tighten", "close"))
            for bad in ("/manage?side=1", "/manage?" + q + "&style=yolo", "/manage?" + q.replace("risk=0.003", "risk=nan") + "&style=big"):
                with self.assertRaises(urllib.error.HTTPError) as e:
                    urllib.request.urlopen(base + bad, timeout=60)
                self.assertEqual(e.exception.code, 422)
                e.exception.close()
            req = urllib.request.Request(base + "/signal", method="POST", data=b"{}")
            with self.assertRaises(urllib.error.HTTPError) as e:
                urllib.request.urlopen(req, timeout=10)
            self.assertEqual(e.exception.code, 405)
            e.exception.close()
        finally:
            srv.shutdown()
            srv.server_close()


if __name__ == "__main__":
    unittest.main()
