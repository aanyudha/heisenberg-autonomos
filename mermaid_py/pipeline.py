"""Alur lengkap: data -> fitur/label -> walk-forward + holdout -> model akhir -> sinyal shadow."""
from __future__ import annotations

import hashlib
import json
import time

import numpy as np

from . import data, evaluate, features, store
from .config import CLASSES, HOUR, SKIP, Config, data_dir
from .nn_numpy import count, init_params, predict_proba
from .train import Scaler, fit, sequences


def fingerprint(frames: dict) -> str:
    h = hashlib.sha256()
    for k in sorted(frames):
        h.update(k.encode())
        h.update(np.ascontiguousarray(frames[k]).tobytes())
    return h.hexdigest()[:16]


def train(source: str, path: str | None = None, cfg: Config | None = None, backend: str = "numpy",
          frames: dict | None = None, costs=None, log=print) -> dict:
    cfg = cfg or Config()
    if cfg.train.ensemble != 1 or cfg.train.mirror:
        raise ValueError("ENSEMBLE_EXPERIMENT_ONLY")  # model aktif masih satu set bobot
    frames = frames if frames is not None else data.load(source, path)
    costs = costs or (data.load_costs() if source != "synthetic" else data.Costs())
    ds = evaluate.dataset(frames, cfg, costs)
    n_params = count(init_params(cfg.model, ds["X"].shape[1]))
    log(f"Data {source}: {len(frames['H1'])} H1, {len(ds['idx'])} keputusan berlabel, "
        f"{cfg.model.n_layers} layer, {n_params:,} parameter, biaya evaluasi {costs.round_trip:.2f} pip ({costs.source})")
    log("Sebaran label: " + ", ".join(f"{c} {np.mean(ds['y'] == i):.0%}" for i, c in enumerate(CLASSES)))
    folds = evaluate.run_folds(ds, cfg, backend, log)
    verdict = evaluate.gate(folds, cfg)
    boost = evaluate.gate(folds, cfg, "boosting") if "boosting" in folds["holdout"] else None

    # Model akhir untuk sinyal shadow: dilatih pada semua sampel berlabel.
    log("[final] latih model akhir pada semua data berlabel")
    scaler = Scaler.fit(ds["X"][: ds["idx"][-1] + 1])
    Xs = scaler(ds["X"])
    final = fit(sequences(Xs, ds["idx"], cfg.model.seq_len), ds["y"], cfg, backend, log=log, seed_offset=99)
    manifest = store.save(final["params"], scaler, dict(
        version=1, kind="mermaid_py.transformer", source=source, backend=backend,
        config=cfg.to_dict(), features=list(features.NAMES), parameters=n_params,
        data=dict(fingerprint=fingerprint(frames), h1=len(frames["H1"]), decisions=int(len(ds["idx"])),
                  first=int(frames["H1"][0, 0]), last=int(frames["H1"][-1, 0])),
        costs=dict(vars(costs)), folds=folds, gate=verdict, boosting_gate=boost,
        final=dict(history=final["history"], seconds=final["seconds"]),
    ))
    report = data_dir() / "reports"
    report.mkdir(parents=True, exist_ok=True)
    (report / f"{manifest['id']}.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    log(f"Model {manifest['id']} disimpan. Layak dipakai: {'YA' if verdict['eligible'] else 'TIDAK'}")
    for r in verdict["reasons"]:
        log(f"  - {r}")
    return manifest


def signal(frames: dict, mid: str | None = None, now_ms: int | None = None) -> dict:
    """Prediksi untuk candle H1 terakhir yang sudah tutup. Tidak punya wewenang order."""
    params, mean, std, manifest = store.load(mid)
    cfg = Config.from_dict(manifest["config"])
    now_ms = now_ms or int(time.time() * 1000)
    h1 = frames["H1"]
    closed = np.flatnonzero(h1[:, 0] + HOUR <= now_ms)
    if not len(closed):
        raise ValueError("NO_CLOSED_H1")
    frames = {k: v for k, v in frames.items()}
    frames["H1"] = h1[: closed[-1] + 1]
    X, _, _ = features.h1_features(frames)
    i = len(X) - 1
    T = cfg.model.seq_len
    if i - T + 1 < features.WARMUP:
        raise ValueError("INSUFFICIENT_DATA")
    Xs = np.clip((X - mean) / std, -6, 6).astype(np.float32)
    prob = predict_proba(params, sequences(Xs, np.array([i]), T), cfg.model)[0]
    action = int(evaluate.policy(prob[None], cfg.eval.threshold)[0])
    eligible = bool(manifest["gate"]["eligible"])
    decision = int(frames["H1"][i, 0] + HOUR)
    return dict(
        mode="shadow", authority="none", model=manifest["id"], source=manifest["source"],
        decisionTime=decision, barAgeSeconds=round((now_ms - decision) / 1000, 1),
        probabilities={c: round(float(prob[k]), 4) for k, c in enumerate(CLASSES)},
        action=CLASSES[action], eligible=eligible,
        actionable=eligible and action != SKIP,
        gateReasons=manifest["gate"]["reasons"], generatedAt=now_ms,
    )
