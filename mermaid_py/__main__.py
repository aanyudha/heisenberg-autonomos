"""CLI Mermaid Python.

    python -m mermaid_py doctor
    python -m mermaid_py train   --source synthetic|history|import [--path F] [--backend numpy|torch] [--epochs N]
    python -m mermaid_py signal  --source history
    python -m mermaid_py experiment --source history [--variant NAME] [--threads 4] [--seed N]
    python -m mermaid_py meta    --source history   (pelajaran dari backtest strategi A)
    python -m mermaid_py learn   --source history   (satu putaran latihan lengkap, dipakai tombol di web)
    python -m mermaid_py serve   --source history [--port 8765]
"""
from __future__ import annotations

import argparse
import json
import platform
import sys
from dataclasses import replace

from . import data, experiment, meta, nn_torch, pipeline
from .config import ROOT, Config, data_dir
from .nn_numpy import count, init_params
from .features import NAMES


def doctor() -> int:
    cfg = Config()
    info = dict(python=platform.python_version(), numpy=__import__("numpy").__version__,
                torch=(nn_torch.torch.__version__ if nn_torch.available() else None),
                sklearn=None, data_dir=str(data_dir()),
                layers=cfg.model.n_layers, parameters=count(init_params(cfg.model, len(NAMES))),
                history=(ROOT / "data" / "mermaid" / "history.db").is_file())
    try:
        import sklearn
        info["sklearn"] = sklearn.__version__
    except ImportError:
        pass
    try:
        info["costs"] = vars(data.load_costs())
    except Exception as e:  # noqa: BLE001
        info["costs"] = f"tidak terbaca: {e}"
    print(json.dumps(info, indent=2))
    return 0


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="mermaid_py")
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("doctor")
    for name in ("train", "signal", "serve", "meta", "learn", "experiment"):
        p = sub.add_parser(name)
        p.add_argument("--source", default="history", choices=("synthetic", "history", "import"))
        p.add_argument("--path")
        if name in ("meta", "learn"):
            p.add_argument("--backend", default="torch" if nn_torch.available() else "numpy", choices=("numpy", "torch"))
        if name == "train":
            p.add_argument("--backend", default="torch" if nn_torch.available() else "numpy", choices=("numpy", "torch"))
            p.add_argument("--epochs", type=int)
        if name == "experiment":
            p.add_argument("--variant", action="append", choices=tuple(experiment.VARIANTS))
            p.add_argument("--threads", type=int, default=4, help="batas thread CPU agar serve tetap lancar")
            p.add_argument("--seed", type=int, help="titik awal acak lain untuk mengulang percobaan")
        if name == "serve":
            p.add_argument("--host", default="127.0.0.1")
            p.add_argument("--port", type=int, default=8765)
            p.add_argument("--backend", default="torch" if nn_torch.available() else "numpy", choices=("numpy", "torch"))
            p.add_argument("--retrain-hours", type=float, default=24.0)
            p.add_argument("--min-new-bars", type=int, default=24)
            p.add_argument("--no-train", action="store_true", help="hanya prediksi + penilaian, tanpa latihan ulang otomatis")
    a = ap.parse_args(argv)
    if a.cmd == "doctor":
        return doctor()
    if a.cmd == "experiment":
        if not nn_torch.available():
            raise SystemExit("PyTorch diperlukan untuk dropout")
        import torch
        torch.set_num_threads(a.threads)
        r = experiment.run(a.source, a.path, a.variant, seed=a.seed)
        print(json.dumps(r["variants"], indent=2))
        return 0
    if a.cmd == "train":
        cfg = Config()
        if a.epochs:
            cfg = replace(cfg, train=replace(cfg.train, epochs=a.epochs))
        m = pipeline.train(a.source, a.path, cfg, a.backend)
        print(json.dumps(dict(id=m["id"], gate=m["gate"], boosting_gate=m["boosting_gate"]), indent=2))
        return 0
    if a.cmd == "meta":
        m = meta.train(data.load(a.source, a.path), backend=a.backend)
        print(json.dumps(dict(id=m["id"], gate=m["gate"]), indent=2))
        return 0
    if a.cmd == "signal":
        print(json.dumps(pipeline.signal(data.load(a.source, a.path)), indent=2))
        return 0
    if a.cmd == "learn":
        from .runner import Runner
        return Runner(a.source, a.path, backend=a.backend, status_file="learn.json").once()
    from .api import Service, make_server
    from .runner import Runner
    srv = make_server(Service(a.source, a.path), a.host, a.port)
    runner = Runner(a.source, a.path, a.retrain_hours, a.min_new_bars, a.backend, auto_train=not a.no_train)
    runner.start()
    print(f"Large Language Mermaid di http://{a.host}:{srv.server_address[1]} (GET /health /signal /model).")
    print(f"Belajar otomatis: {'mati' if a.no_train else f'latihan ulang tiap {a.retrain_hours:g} jam bila ada {a.min_new_bars} candle H1 baru'}; "
          "prediksi shadow dicatat dan dinilai. Ctrl+C untuk berhenti.")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        runner.stop()
        srv.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
