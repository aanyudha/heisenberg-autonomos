"""Percobaan pembanding: model biasa vs dropout vs ensemble, dengan ujian yang sama.

Hanya membaca histori (read-only) dan menulis laporan ke data/mermaid_py/experiments.
Tidak menyimpan model, tidak mengubah latest.json, tidak punya jalur order.
"""
from __future__ import annotations

import json
import time
from dataclasses import replace

from . import data, early_exit, evaluate
from .config import Config, data_dir

VARIANTS = {
    "biasa": dict(dropout=0.0, ensemble=1),
    "dropout-0.1": dict(dropout=0.1, ensemble=1),
    "dropout-0.2": dict(dropout=0.2, ensemble=1),
    "ensemble-5": dict(dropout=0.0, ensemble=5),
    "dropout-0.1+ensemble-5": dict(dropout=0.1, ensemble=5),
}


def variant(cfg: Config, dropout: float, ensemble: int) -> Config:
    return replace(cfg, model=replace(cfg.model, dropout=dropout), train=replace(cfg.train, ensemble=ensemble))


def summary(folds: dict, verdict: dict) -> dict:
    t = {k: v["transformer"] for k, v in folds.items()}
    return dict(
        eligible=verdict["eligible"], reasons=verdict["reasons"], wf_pf_wins=verdict["wf_pf_wins"],
        wf_pf=[t[k]["pf"] for k in sorted(t) if k.startswith("wf")],
        wf_precision=[t[k]["precision"] for k in sorted(t) if k.startswith("wf")],
        wf_random=[t[k]["random_precision"] for k in sorted(t) if k.startswith("wf")],
        wf_trades=verdict["wf_trades"], holdout_pf=verdict["holdout_pf"], holdout_trades=verdict["holdout_trades"],
        holdout_precision=t["holdout"]["precision"], holdout_random=t["holdout"]["random_precision"],
        holdout_pips=t["holdout"]["pips"], epochs=[folds[k]["epochs"] for k in sorted(folds)],
        calibration={k: folds[k]["calibration"] for k in sorted(folds) if "calibration" in folds[k]},
        early_exit={k: folds[k]["early_exit"] for k in sorted(folds) if "early_exit" in folds[k]},
    )


def run(source: str = "history", path: str | None = None, names=None, backend: str = "torch",
        frames: dict | None = None, cfg: Config | None = None, log=print, seed: int | None = None) -> dict:
    cfg = cfg or Config()
    if seed is not None:
        cfg = replace(cfg, train=replace(cfg.train, seed=seed))
    frames = frames if frames is not None else data.load(source, path)
    costs = data.load_costs() if source != "synthetic" else data.Costs()
    ds = evaluate.dataset(frames, cfg, costs)
    out_dir = data_dir() / "experiments"
    out_dir.mkdir(parents=True, exist_ok=True)
    stamp = time.strftime("%Y%m%d-%H%M%S")
    report = dict(source=source, started=stamp, seed=cfg.train.seed, decisions=int(len(ds["idx"])), variants={})
    for name in names or list(VARIANTS):
        v = VARIANTS[name]
        log(f"=== {name}: dropout {v['dropout']}, ensemble {v['ensemble']} ===")
        t0 = time.time()
        c = variant(cfg, **v)
        folds = evaluate.run_folds(ds, c, backend, log, calibrate=True)
        for k, f in folds.items():
            te, act = f.pop("_te"), f.pop("_act")
            f["early_exit"] = early_exit.compare(frames["H1"], ds, te, act, c.label)
        s = summary(folds, evaluate.gate(folds, c))
        s.update(v, minutes=round((time.time() - t0) / 60, 1))
        report["variants"][name] = s
        log(f"=== {name}: WF PF>1 {s['wf_pf_wins']}/4, holdout PF {evaluate.fmt(s['holdout_pf'])}, "
            f"layak {'YA' if s['eligible'] else 'TIDAK'}, {s['minutes']} menit ===")
        (out_dir / f"{stamp}.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    return report
