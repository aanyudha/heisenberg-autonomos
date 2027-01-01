"""Alur lengkap: data -> fitur/label -> walk-forward + holdout -> model akhir -> sinyal shadow."""
from __future__ import annotations

import dataclasses
import hashlib
import json
import time

import numpy as np

from . import data, evaluate, features, store
from .config import BUY, CLASSES, HOUR, SELL, SKIP, Config, data_dir
from .nn_numpy import count, init_params, predict_proba
from .train import Scaler, fit, sequences


def fingerprint(frames: dict) -> str:
    h = hashlib.sha256()
    for k in sorted(frames):
        h.update(k.encode())
        h.update(np.ascontiguousarray(frames[k]).tobytes())
    return h.hexdigest()[:16]


def arch_label(cfg: Config) -> str:
    m = cfg.model
    return f"GRU {m.gru_hidden} neuron" if m.arch == "gru" else f"transformer {m.n_layers} layer"


def train(source: str, path: str | None = None, cfg: Config | None = None, backend: str = "numpy",
          frames: dict | None = None, costs=None, log=print, manage_positions: bool = True) -> dict:
    cfg = cfg or Config()
    if cfg.model.arch != "transformer" and backend != "torch":
        # GRU hanya dilatih dengan PyTorch; tanpa itu tetap transformer seperti sebelumnya.
        log(f"Arsitektur {cfg.model.arch} butuh PyTorch; backend {backend} memakai transformer.")
        cfg = dataclasses.replace(cfg, model=dataclasses.replace(cfg.model, arch="transformer"))
    frames = frames if frames is not None else data.load(source, path)
    costs = costs or (data.load_costs() if source != "synthetic" else data.Costs())
    ds = evaluate.dataset(frames, cfg, costs)
    n_params = count(init_params(cfg.model, ds["X"].shape[1]))
    log(f"Data {source}: {len(frames['H1'])} H1, {len(ds['idx'])} keputusan berlabel, "
        f"{arch_label(cfg)}, {n_params:,} parameter, biaya evaluasi {costs.round_trip:.2f} pip ({costs.source})")
    log("Sebaran label: " + ", ".join(f"{c} {np.mean(ds['y'] == i):.0%}" for i, c in enumerate(CLASSES)))
    folds = evaluate.run_folds(ds, cfg, backend, log, calibrate=True)
    # Peluang luar sampel tiap lipatan dipakai melatih pengelola posisi, tidak disimpan di manifest.
    private = {k: {f: v.pop(f) for f in ("_te", "_act", "_prob")} for k, v in folds.items()}
    verdict = evaluate.gate(folds, cfg)
    boost = evaluate.gate(folds, cfg, "boosting") if "boosting" in folds["holdout"] else None

    # Model akhir untuk sinyal shadow: dilatih pada semua sampel berlabel.
    log("[final] latih model akhir pada semua data berlabel")
    scaler = Scaler.fit(ds["X"][: ds["idx"][-1] + 1])
    Xs = scaler(ds["X"])
    x_all = sequences(Xs, ds["idx"], cfg.model.seq_len)
    aug = None
    if cfg.train.mirror:
        y = ds["y"]
        aug = (sequences(scaler(features.mirror(ds["X"])), ds["idx"], cfg.model.seq_len),
               np.where(y == BUY, SELL, np.where(y == SELL, BUY, y)))
    members = [fit(x_all, ds["y"], cfg, backend, log=log, seed_offset=99 + 1000 * e, aug=aug)
               for e in range(max(1, cfg.train.ensemble))]
    final = members[0]
    # Dipasang 31 Des 2026: hasil latihan hanya menjadi model aktif bila lolos syarat,
    # atau bila model aktif sekarang tidak ada / juga tidak lolos. Syaratnya sendiri tidak diubah.
    active = store.active_manifest()
    keep = (not verdict["eligible"] and active is not None
            and bool((active.get("gate") or {}).get("eligible")))
    manifest = store.save([m["params"] for m in members], scaler, dict(
        version=1, kind=f"mermaid_py.{cfg.model.arch}", arch=cfg.model.arch, source=source, backend=backend,
        config=cfg.to_dict(), features=list(features.NAMES), parameters=n_params,
        ensemble=len(members), mirror=bool(cfg.train.mirror),
        data=dict(fingerprint=fingerprint(frames), h1=len(frames["H1"]), decisions=int(len(ds["idx"])),
                  first=int(frames["H1"][0, 0]), last=int(frames["H1"][-1, 0])),
        costs=dict(vars(costs)), folds=folds, gate=verdict, boosting_gate=boost,
        final=dict(history=final["history"], seconds=float(sum(m["seconds"] for m in members))),
        activated=not keep, kept=active["id"] if keep else None,
    ), activate=not keep)
    report = data_dir() / "reports"
    report.mkdir(parents=True, exist_ok=True)
    (report / f"{manifest['id']}.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    log(f"Model {manifest['id']} disimpan. Layak dipakai: {'YA' if verdict['eligible'] else 'TIDAK'}")
    for r in verdict["reasons"]:
        log(f"  - {r}")
    if keep:
        log(f"Model {manifest['id']} tidak dipasang; model aktif {active['id']} yang lolos syarat tetap dipakai.")
    if manage_positions and keep:
        # 1 Jan 2027: pengelola posisi belajar dari peluang model sinyal ini; bila model ini
        # tidak dipasang, pengelola aktif (milik model sinyal aktif) juga tidak diganti.
        log(f"[manage] dilewati: model sinyal {manifest['id']} tidak dipasang, pengelola aktif tetap.")
        manifest["manage"] = dict(skipped=True)
    elif manage_positions:
        # Dipasang 31 Des 2026 atas permintaan pemilik: setiap latihan ikut melatih Mermaid
        # mengelola posisi (gaya amankan untung / kejar untung besar). Gagal di sini tidak
        # membatalkan model sinyal.
        from . import manage
        try:
            for k, v in private.items():
                folds[k].update(v)
            mm = manage.train_all(frames, ds, folds, cfg, entry_model=manifest["id"], log=log)
            manifest["manage"] = dict(id=mm["id"], activated=mm["activated"],
                                      eligible={s: mm["gate"][s]["eligible"] for s in manage.STYLES})
        except Exception as e:  # noqa: BLE001
            log(f"[manage] gagal: {str(e)[:200]}")
            manifest["manage"] = dict(error=str(e)[:200])
        finally:
            for v in folds.values():
                for f in ("_te", "_act", "_prob"):
                    v.pop(f, None)
    return manifest


def signal(frames: dict, mid: str | None = None, now_ms: int | None = None) -> dict:
    """Prediksi untuk candle H1 terakhir yang sudah tutup. Tidak punya wewenang order."""
    members, mean, std, manifest = store.load_members(mid)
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
    x = sequences(Xs, np.array([i]), T)
    prob = np.mean([predict_proba(p, x, cfg.model)[0] for p in members], axis=0)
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
