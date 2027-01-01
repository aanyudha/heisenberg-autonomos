"""Pelajaran dari backtest strategi A (meta-labeling).

Strategi A menentukan ARAH; model ini hanya menilai apakah sinyal itu layak diambil.
Contoh latihnya adalah setiap sinyal A di histori beserta hasil akhirnya setelah biaya,
termasuk sinyal yang ditolak demo karena ruang ke TP kurang (kolom room). Sumbernya
data/backtests/signals.json yang ditulis backtest aplikasi.

Pelajaran tambahan: berapa ruang ke support/resistance H1 dibanding yang dibutuhkan TP,
arah BUY/SELL, dan spread. Histori tidak mencatat spread, jadi setiap sinyal latih juga
diputar ulang dengan spread lain (0,2 dan 1,0 pip) supaya model belajar pengaruhnya.
Ujian hanya memakai biaya pemilik.

Arsitekturnya sama (4 layer); jumlah layer sengaja tidak ditambah karena datanya sedikit.
Pembagian waktu, purge dan gerbang sama dengan model utama; pembandingnya adalah
mengambil SEMUA sinyal. Mode shadow: tidak ada jalur order.
"""
from __future__ import annotations

import hashlib
import json
import os
from dataclasses import replace
from pathlib import Path

import numpy as np

from . import evaluate, features, store
from .config import HOUR, ROOT, Config
from .nn_numpy import count, predict_proba
from .train import Scaler, fit, sequences

FOLDER = "meta-v2"
CLASSES = ("LEWATI", "AMBIL")
THRESHOLD = 0.5   # tetap, tidak dituning pada data uji
MIN_SIGNALS = 300
# Fitur yang berubah tanda untuk SELL, supaya BUY dan SELL menjadi pelajaran yang sama.
FLIP = [features.NAMES.index(n) for n in
        ("ret1", "ret6", "body", "rsi", "ema20_dist", "ema50_dist", "d1_trend", "d1_ret5", "m5_mom")]
UP, LOW = features.NAMES.index("upper_wick"), features.NAMES.index("lower_wick")
TRADE = ("sl_atr", "tp_sl", "room", "side", "room_ratio", "room_atr", "room_open", "back_atr", "spread_sl")
FIELDS = ("at", "side", "room", "roomPips", "backPips", "slPips", "tpPips", "exitAt", "pips")


def signals_path() -> Path:
    return Path(os.environ.get("MERMAID_PY_SIGNALS", ROOT / "data" / "backtests" / "signals.json"))


def read_signals(path: Path | None = None) -> dict | None:
    path = path or signals_path()
    if not path.is_file() or path.is_symlink() or path.stat().st_size > 20_000_000:
        return None
    raw = json.loads(path.read_text(encoding="utf-8"))
    if raw.get("version") != 1 or raw.get("strategy") != "trend":
        raise ValueError("SIGNAL_SCHEMA")
    rows = raw["signals"]
    if any("roomPips" not in r for r in rows[:1]):
        return None  # ditulis backtest versi lama: tunggu backtest berikutnya
    s = _columns(rows, float((raw.get("costs") or {}).get("spread", 0.5)))
    s["fingerprint"] = hashlib.sha256(json.dumps(rows, sort_keys=True).encode()).hexdigest()[:16]
    s["costs"] = raw.get("costs")
    s["cases"] = [_columns(c["signals"], float(c["spread"])) for c in raw.get("spreads", ())]
    return s


def _columns(rows: list, spread: float) -> dict:
    s = {k: np.array([r[k] for r in rows], dtype=float) for k in FIELDS}
    n = len(rows)
    s["spread"] = np.full(n, spread)
    if n and (not all(np.isfinite(v).all() for v in s.values()) or not np.isin(s["side"], (1, -1)).all()
              or (np.diff(s["at"]) <= 0).any() or (s["exitAt"] <= s["at"]).any() or (s["slPips"] <= 0).any()):
        raise ValueError("SIGNAL_VALUES")
    return s


def dataset(frames: dict, s: dict, cfg: Config) -> dict:
    X, atr, _ = features.h1_features(frames)
    T = cfg.model.seq_len
    # Candle H1 terakhir yang SUDAH tutup saat sinyal muncul.
    i = np.searchsorted(frames["H1"][:, 0] + HOUR, s["at"], side="right") - 1
    ok = (i >= features.WARMUP + T - 1) & (s["at"] - (frames["H1"][np.maximum(i, 0), 0] + HOUR) <= HOUR)
    i = i[ok]
    s = {k: (v[ok] if isinstance(v, np.ndarray) else v) for k, v in s.items()}
    mirror = X.copy()
    mirror[:, FLIP] *= -1
    mirror[:, [UP, LOW]] = X[:, [LOW, UP]]
    pip_atr = np.maximum(atr[i], 1e-10) * 1e4
    is_open = s["roomPips"] <= 0  # harga sudah melewati level H1: tidak ada penghalang di depan
    trade = np.column_stack([
        s["slPips"] / pip_atr, s["tpPips"] / s["slPips"], s["room"], s["side"],
        np.where(is_open, 2, np.clip(s["roomPips"] / s["tpPips"], 0, 2)),
        np.where(is_open, 5, np.clip(s["roomPips"] / pip_atr, 0, 5)), is_open,
        np.clip(s["backPips"] / pip_atr, -5, 10), s["spread"] / s["slPips"]])
    return dict(X=X, mirror=mirror, trade=trade, idx=i, at=s["at"], end=s["exitAt"], side=s["side"],
                room=s["room"] > 0, pips=s["pips"], y=(s["pips"] > 0).astype(int))


def merge(parts: list[dict]) -> dict:
    """Gabung kasus biaya untuk LATIHAN, urut waktu supaya ekor validasi tetap kronologis."""
    keys = ("trade", "idx", "at", "end", "side", "room", "pips", "y")
    out = {k: np.concatenate([p[k] for p in parts]) for k in keys}
    order = np.argsort(out["at"], kind="stable")
    return dict({k: v[order] for k, v in out.items()}, X=parts[0]["X"], mirror=parts[0]["mirror"])


def insights(s: dict, events=None) -> list[dict]:
    """Ringkasan pelajaran yang dilihat model, setiap sinyal dinilai sendiri setelah biaya."""
    ratio, is_open, p = s["roomPips"] / s["tpPips"], s["roomPips"] <= 0, s["pips"]

    def row(group, key, x):
        return dict(group=group, key=key, signals=int(len(x)), pf=_pf(x), win=float((x > 0).mean()) if len(x) else None)
    out = [row("side", "BUY", p[s["side"] > 0]), row("side", "SELL", p[s["side"] < 0]),
           row("room", "under50", p[~is_open & (ratio < 0.5)]),
           row("room", "under100", p[~is_open & (ratio >= 0.5) & (s["room"] == 0)]),
           row("room", "enough", p[~is_open & (s["room"] > 0)]), row("room", "open", p[is_open])]
    if events is not None and (events[:, 1] == 1).any():
        big = events[events[:, 1] == 1, 0]
        near = np.array([np.abs(big - t).min() <= HOUR / 2 for t in s["at"]], dtype=bool)
        out += [row("news", "near", p[near]), row("news", "far", p[~near])]
    cases = sorted((c for c in [s] + s["cases"] if len(c["pips"])), key=lambda c: c["spread"][0])
    return out + [row("spread", f"{c['spread'][0]:g}", c["pips"]) for c in cases]


def _inputs(ds: dict, rows: np.ndarray, scaler: Scaler, T: int) -> np.ndarray:
    f = ds["X"].shape[1]
    base = np.where((ds["side"][rows] > 0)[:, None, None], sequences(ds["X"], ds["idx"][rows], T),
                    sequences(ds["mirror"], ds["idx"][rows], T))
    extra = np.repeat(ds["trade"][rows][:, None, :], T, axis=1)
    x = np.concatenate([base, extra], axis=2)
    assert x.shape[2] == f + len(TRADE)
    return scaler(x)


def _scaler(ds: dict, rows: np.ndarray) -> Scaler:
    """Z-score dari baris latih saja, kedua arah, agar tidak mengintip periode uji."""
    last = ds["idx"][rows[-1]] + 1
    both = np.vstack([ds["X"][:last], ds["mirror"][:last]])
    t = ds["trade"][rows]
    return Scaler(np.r_[both.mean(0), t.mean(0)],
                  np.r_[np.where(both.std(0) > 1e-8, both.std(0), 1), np.where(t.std(0) > 1e-8, t.std(0), 1)])


def _pf(p: np.ndarray):
    v = evaluate._pf(p)
    return None if v is None else min(v, 99.0)  # tak hingga bukan JSON yang sah


def score(take: np.ndarray, pips: np.ndarray) -> dict:
    p = pips[take]
    curve = np.r_[0, np.cumsum(p)]
    return dict(trades=int(len(p)), signals=int(len(pips)), pf=_pf(p), pips=float(p.sum()),
                precision=float((p > 0).mean()) if len(p) else None,
                max_dd=float((np.maximum.accumulate(curve) - curve).max()),
                random_precision=float((pips > 0).mean()) if len(pips) else None, random_pf=_pf(pips))


def _boost(pool, ds, tr, te, scaler, T, seed):
    try:
        from sklearn.ensemble import HistGradientBoostingClassifier
    except ImportError:
        return None
    flat = lambda d, r: _inputs(d, r, scaler, T)[:, -1, :]  # noqa: E731
    clf = HistGradientBoostingClassifier(max_iter=100, learning_rate=0.05, max_leaf_nodes=7, l2_regularization=1.0,
                                         class_weight="balanced", random_state=seed)
    clf.fit(flat(pool, tr), pool["y"][tr])
    return clf.predict_proba(flat(ds, te))[:, list(clf.classes_).index(1)] >= THRESHOLD


def train(frames: dict, s: dict | None = None, cfg: Config | None = None, backend: str = "numpy", log=print) -> dict:
    cfg = cfg or Config()
    # Meta-model sumber C tetap transformer; GRU bawaan hanya untuk otak sinyal utama.
    cfg = replace(cfg, model=replace(cfg.model, arch="transformer"))
    cfg = replace(cfg, model=replace(cfg.model, n_classes=2))
    s = s or read_signals()
    if s is None:
        raise FileNotFoundError("NO_SIGNALS")
    ds = dataset(frames, s, cfg)
    pool = merge([ds] + [dataset(frames, c, cfg) for c in s["cases"]])
    n, T = len(ds["y"]), cfg.model.seq_len
    if n < MIN_SIGNALS or len(np.unique(ds["y"])) < 2:
        raise ValueError("TOO_FEW_SIGNALS")
    log(f"[meta] {n} sinyal strategi A, {ds['y'].mean():.0%} untung, {int(ds['room'].sum())} lolos syarat ruang ke TP")
    folds = {}
    for k, sp in enumerate(evaluate.splits(n, ds["end"], ds["at"], cfg.eval.folds, cfg.eval.holdout)):
        te = sp["test"]
        # Semua kasus biaya dari sinyal yang selesai sebelum periode uji mulai.
        tr = np.flatnonzero((pool["end"] < ds["at"][te[0]]) & (pool["at"] < ds["at"][te[0]]))
        scaler = _scaler(pool, tr)
        m = fit(_inputs(pool, tr, scaler, T), pool["y"][tr], cfg, backend, seed_offset=200 + k)
        take = predict_proba(m["params"], _inputs(ds, te, scaler, T), cfg.model)[:, 1] >= THRESHOLD
        row = dict(transformer=score(take, ds["pips"][te]), demo=score(take[ds["room"][te]], ds["pips"][te][ds["room"][te]]),
                   train=int(len(sp["train"])), test=int(len(te)), epochs=len(m["history"]),
                   start=int(ds["at"][te[0]]), end=int(ds["at"][te[-1]]))
        b = _boost(pool, ds, tr, te, scaler, T, cfg.train.seed)
        if b is not None:
            row["boosting"] = score(b, ds["pips"][te])
        folds[sp["name"]] = row
        r = row["transformer"]
        log(f"[meta] {sp['name']}: ambil {r['trades']}/{r['signals']}, PF {evaluate.fmt(r['pf'])}, "
            f"ambil semua PF {evaluate.fmt(r['random_pf'])}")
    verdict = evaluate.gate(folds, cfg)
    verdict["reasons"] = [r.replace("arah acak", "mengambil semua sinyal") for r in verdict["reasons"]]
    rows = np.arange(len(pool["y"]))
    scaler = _scaler(pool, rows)
    final = fit(_inputs(pool, rows, scaler, T), pool["y"], cfg, backend, seed_offset=299)
    m = store.save(final["params"], scaler, dict(
        version=1, kind="mermaid_py.meta", backend=backend, config=cfg.to_dict(), threshold=THRESHOLD,
        features=list(features.NAMES) + list(TRADE), parameters=count(final["params"]),
        data=dict(fingerprint=s["fingerprint"], signals=n, wins=int(ds["y"].sum()), room=int(ds["room"].sum()),
                  first=int(ds["at"][0]), last=int(ds["at"][-1]), lastExit=int(ds["end"].max())),
        costs=s["costs"], insights=insights(s, frames.get("news")), folds=folds, gate=verdict, final=dict(history=final["history"], seconds=final["seconds"]),
    ), FOLDER)
    log(f"[meta] model {m['id']} disimpan. Layak dipakai: {'YA' if verdict['eligible'] else 'TIDAK'}")
    return m


def judge(frames: dict, s: dict, mid: str | None = None) -> list[dict]:
    """Nilai sinyal yang muncul SETELAH data latih model. Ini ujian jujur, bukan hafalan."""
    params, mean, std, m = store.load(mid, FOLDER)
    cfg = Config.from_dict(m["config"])
    ds = dataset(frames, s, cfg)
    rows = np.flatnonzero(ds["at"] > m["data"]["lastExit"])
    if not len(rows):
        return []
    p = predict_proba(params, _inputs(ds, rows, Scaler(mean, std), cfg.model.seq_len), cfg.model)[:, 1]
    return [dict(model=m["id"], at=int(ds["at"][r]), side=int(ds["side"][r]), room=bool(ds["room"][r]),
                 probability=round(float(q), 4), take=bool(q >= m["threshold"]), pips=round(float(ds["pips"][r]), 2))
            for r, q in zip(rows, p)]
