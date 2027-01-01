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
    if m.arch == "stack":
        return f"rangkaian: penjaga + transformer {m.n_layers} layer + GRU {m.gru_hidden} neuron + hakim"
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
    arch = cfg.model.arch
    brains = ("transformer", "gru") if arch == "stack" else (arch,)
    cfgs = {b: dataclasses.replace(cfg, model=dataclasses.replace(cfg.model, arch=b)) for b in brains}
    n_params = sum(count(init_params(c.model, ds["X"].shape[1])) for c in cfgs.values())
    log(f"Data {source}: {len(frames['H1'])} H1, {len(ds['idx'])} keputusan berlabel, "
        f"{arch_label(cfg)}, {n_params:,} parameter, biaya evaluasi {costs.round_trip:.2f} pip ({costs.source})")
    log("Sebaran label: " + ", ".join(f"{c} {np.mean(ds['y'] == i):.0%}" for i, c in enumerate(CLASSES)))
    runs = {}
    for b, c in cfgs.items():
        if arch == "stack":
            log(f"[{b}] walk-forward otak {b}")
        runs[b] = evaluate.run_folds(ds, c, backend, log, calibrate=True)
    st = None
    if arch == "stack":
        from . import stack
        ds["H1t"] = frames["H1"][:, 0]
        st = stack.fit(ds, runs["transformer"], runs["gru"], cfg, log)
        folds = runs["transformer"]
        for k, row in folds.items():
            for f in ("_te", "_act", "_prob"):
                row.pop(f)
                runs["gru"][k].pop(f)
            # kolom "transformer" tetap dipakai gerbang dan tampilan: isinya keputusan rangkaian
            row.update(transformer=st["periods"][k]["stack"], brains=st["periods"][k]["parts"],
                       judged=st["periods"][k]["judged"], guard_unknown=st["periods"][k]["guard_unknown"],
                       gru_epochs=runs["gru"][k]["epochs"])
        private = {k: dict(_te=v["te"], _act=v["act"], _prob=v["prob"]) for k, v in st["prob"].items()}
    else:
        folds = runs[arch]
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
    members = [fit(x_all, ds["y"], c, backend, log=log, seed_offset=99 + 1000 * e, aug=aug)
               for c in cfgs.values() for e in range(max(1, cfg.train.ensemble))]
    final = members[0]
    params = [m["params"] for m in members] + ([st["extra"]] if st else [])
    # 31 Des 2026: hasil latihan hanya menjadi model aktif bila lolos syarat, atau bila model
    # aktif tidak ada / juga tidak lolos. 1 Jan 2027: pemilik memutuskan hasil terbaru selalu
    # dipasang di demo (promote "always"); syarat tetap dihitung dan dicatat apa adanya.
    active = store.active_manifest()
    keep = (cfg.train.promote == "gate" and not verdict["eligible"] and active is not None
            and bool((active.get("gate") or {}).get("eligible")))
    extra = {}
    if st:
        extra = dict(stack=dict(judges=stack.JUDGES, guard_quantile=stack.GUARD_Q, inputs=list(stack.INPUTS),
                                news=st["news"], brains=list(brains)),
                     trained_until=st["trained_until"])
    manifest = store.save(params, scaler, dict(**extra,
        version=1, kind=f"mermaid_py.{cfg.model.arch}", arch=cfg.model.arch, source=source, backend=backend,
        config=cfg.to_dict(), features=list(features.NAMES), parameters=n_params,
        ensemble=len(members), mirror=bool(cfg.train.mirror),
        data=dict(fingerprint=fingerprint(frames), h1=len(frames["H1"]), decisions=int(len(ds["idx"])),
                  first=int(frames["H1"][0, 0]), last=int(frames["H1"][-1, 0])),
        costs=dict(vars(costs)), folds=folds, gate=verdict, boosting_gate=boost,
        final=dict(history=final["history"], seconds=float(sum(m["seconds"] for m in members))),
        activated=not keep, kept=active["id"] if keep else None, promote=cfg.train.promote,
        previous=active["id"] if active else None,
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


def last_window(frames: dict, cfg: Config, mean, std, now_ms: int):
    """Jendela fitur ternormalisasi untuk candle H1 terakhir yang sudah tutup."""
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
    return sequences(Xs, np.array([i]), T), frames, i


def signal(frames: dict, mid: str | None = None, now_ms: int | None = None) -> dict:
    """Prediksi untuk candle H1 terakhir yang sudah tutup. Tidak punya wewenang order."""
    members, mean, std, manifest = store.load_members(mid)
    cfg = Config.from_dict(manifest["config"])
    now_ms = now_ms or int(time.time() * 1000)
    x, frames_all, i = last_window(frames, cfg, mean, std, now_ms)
    if cfg.model.arch == "stack":
        return _stack_signal(frames, frames_all, i, x, members, mean, std, cfg, manifest, now_ms)
    frames = frames_all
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


def _stack_signal(frames, fr, i, x, members, mean, std, cfg, manifest, now_ms) -> dict:
    from . import stack
    d = stack.decide(frames, fr, i, x, members, mean, std, cfg, manifest)
    eligible = bool(manifest["gate"]["eligible"])
    decision = int(fr["H1"][i, 0] + HOUR)
    r = lambda v: {c: round(float(v[k]), 4) for k, c in enumerate(CLASSES)}
    return dict(
        mode="shadow", authority="none", model=manifest["id"], source=manifest["source"], arch="stack",
        decisionTime=decision, barAgeSeconds=round((now_ms - decision) / 1000, 1),
        probabilities=r(d["judge"]), action=CLASSES[d["action"]], eligible=eligible,
        actionable=eligible and d["action"] != SKIP, gateReasons=manifest["gate"]["reasons"], generatedAt=now_ms,
        parts=dict(transformer=r(d["transformer"]), gru=r(d["gru"]), judge=r(d["judge"]),
                   guard=dict(error=round(d["error"], 4), limit=round(d["limit"], 4), unknown=bool(d["unknown"])),
                   news=d["news"], track=d["track"]),
    )

