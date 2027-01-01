"""Rangkaian lengkap Mermaid (dipasang 1 Jan 2027 atas keputusan pemilik).

    candle H1 -> penjaga (autoencoder) -> Transformer x5 + GRU x5 -> hakim (feedforward x5) -> aturan 45%

- Penjaga: autoencoder kecil yang belajar bentuk pasar dari data latihan. Bila galat
  rekonstruksi candle keputusan di atas persentil 95% data latihan, keputusan menjadi SKIP.
- Hakim: feedforward kecil yang menimbang peluang kedua otak, kondisi pasar, jadwal berita,
  hasil rilis pertama data AS (ALFRED) yang SUDAH terbit pada jam keputusan, dan rekam jejak
  kedua otak pada trade yang hasilnya sudah diketahui. Lima hakim dengan seed berbeda dirata-rata.
- Latihan bertahap: hakim untuk periode k hanya dilatih dari peluang luar sampel periode
  sebelumnya yang labelnya selesai sebelum periode k mulai. Periode wf1 belum punya hakim,
  jadi rangkaian memakai rata-rata kedua otak di sana.

Tidak ada jalur order di sini. Keputusan tetap lewat aplikasi, batas risiko dan SL/TP.
"""
from __future__ import annotations

import json
import math
import os
from pathlib import Path

import numpy as np

from . import evaluate, features
from .config import BUY, HOUR, ROOT, SELL, SKIP, Config, data_dir
from .train import Scaler

ORDER = ("wf1", "wf2", "wf3", "wf4", "holdout")
MARKET = ("atr_rel", "range", "rsi", "ema20_dist", "ema50_dist", "d1_trend", "d1_ret5", "m5_vol", "m5_mom",
          "asia", "london", "newyork", "hour_sin", "hour_cos")
SESSIONS = ("asia", "london", "newyork")
SCHEDULE = ("news_to_high", "news_since_high", "news_to_medium", "news_since_medium")
RELEASES = {"Jobless Claims": "level", "NFP": "level", "CPI": "pct", "Retail Sales": "pct", "GDP": "ann"}
DECAY_H = 72.0
LAGS = (0, 1, 2, 4, 8, 16)
GUARD_Q = 0.95
JUDGES = 5
TRACK, TRACK_SESSION, TRACK_MIN = 50, 30, 10
INPUTS = (["t_skip", "t_buy", "t_sell", "g_skip", "g_buy", "g_sell", "t_conf", "g_conf", "agree", "conflict"]
          + list(MARKET) + ["t_track", "g_track", "t_track_session", "g_track_session"] + list(SCHEDULE)
          + [f"release_{n.lower().replace(' ', '_')}" for n in RELEASES])


def releases_file() -> Path:
    return Path(os.environ.get("MERMAID_RELEASES", ROOT / "data" / "news" / "raw" / "fred-first-release.json"))


def releases(path: Path | None = None):
    """Per seri: waktu terbit (UTC ms) dan kejutan z = (perubahan - rata2 12 rilis sebelumnya) / std."""
    path = path or releases_file()
    if not path.is_file():
        return None
    raw = json.loads(path.read_text(encoding="utf-8")).get("series", {})
    out = {}
    for name, kind in RELEASES.items():
        rows = [r for r in raw.get(name, {}).get("rows", []) if not r.get("missing")]
        if not rows:
            out[name] = (np.zeros(0), np.zeros(0))
            continue
        at = np.array([r["at"] for r in rows], float)
        v = np.array([r["value"] for r in rows], float)
        p = np.array([r["prev"] for r in rows], float)
        ch = v - p if kind == "level" else (v / p - 1) if kind == "pct" else ((v / p) ** 4 - 1)
        z = np.zeros(len(ch))
        for i in range(len(ch)):
            past = ch[max(0, i - 12):i]
            if len(past) >= 4 and past.std() > 0:
                z[i] = np.clip((ch[i] - past.mean()) / past.std(), -4, 4)
        o = np.argsort(at)
        out[name] = (at[o], z[o])
    return out


def release_features(decision: np.ndarray, rel) -> np.ndarray:
    """Kejutan rilis terakhir yang sudah terbit (waktu terbit <= jam keputusan), memudar dalam 72 jam."""
    X = np.zeros((len(decision), len(RELEASES)))
    if rel is None:
        return X
    for c, name in enumerate(RELEASES):
        at, z = rel[name]
        if not len(at):
            continue
        j = np.searchsorted(at, decision, side="right") - 1
        ok = j >= 0
        age = np.where(ok, (decision - at[np.maximum(j, 0)]) / HOUR, np.inf)
        X[:, c] = np.where(ok, z[np.maximum(j, 0)], 0) * np.maximum(0, 1 - age / DECAY_H)
    return X


def news_status(rel) -> dict:
    if rel is None:
        return dict(available=False, latest=None)
    last = max((float(a[-1]) for a, _ in rel.values() if len(a)), default=None)
    return dict(available=True, latest=int(last) if last else None)


def pnl_of(act: np.ndarray, net: np.ndarray) -> np.ndarray:
    return np.where(act == BUY, net[:, 0], np.where(act == SELL, net[:, 1], np.nan))


def track(done_end: np.ndarray, done_pnl: np.ndarray, at: np.ndarray, window: int) -> np.ndarray:
    """Ketepatan (pnl > 0) dari trade terakhir yang SUDAH selesai sebelum tiap waktu `at`."""
    ok = ~np.isnan(done_pnl)
    e, w = done_end[ok], (done_pnl[ok] > 0).astype(float)
    o = np.argsort(e, kind="stable")
    e, w = e[o], w[o]
    cum = np.r_[0, np.cumsum(w)]
    k = np.searchsorted(e, at, side="left")
    lo = np.maximum(0, k - window)
    n = k - lo
    return np.where(n >= TRACK_MIN, (cum[k] - cum[lo]) / np.maximum(n, 1), 0.5)


def session_of(Xraw_rows: np.ndarray) -> np.ndarray:
    return Xraw_rows[:, [features.NAMES.index(n) for n in SESSIONS]].argmax(1)


def inputs(pt, pg, xraw, at_ms, sess, hist, rel, threshold) -> np.ndarray:
    """Masukan hakim untuk keputusan pada waktu at_ms (jam keputusan = candle tutup).
    hist: dict end, t_pnl, g_pnl, sess dari trade yang hasilnya sudah diketahui (waktu dalam ms)."""
    a_t, a_g = evaluate.policy(pt, threshold), evaluate.policy(pg, threshold)
    conf = lambda p: np.max(p[:, 1:], 1)
    cols = [pt, pg, conf(pt)[:, None], conf(pg)[:, None], (a_t == a_g)[:, None],
            ((a_t != SKIP) & (a_g != SKIP) & (a_t != a_g))[:, None],
            xraw[:, [features.NAMES.index(n) for n in MARKET]]]
    for key in ("t_pnl", "g_pnl"):
        cols.append(track(hist["end"], hist[key], at_ms, TRACK)[:, None])
    for key in ("t_pnl", "g_pnl"):
        out = np.full(len(at_ms), 0.5)
        for s in range(3):
            m, hm = sess == s, hist["sess"] == s
            if m.any():
                out[m] = track(hist["end"][hm], hist[key][hm], at_ms[m], TRACK_SESSION)
        cols.append(out[:, None])
    cols.append(xraw[:, [features.NAMES.index(n) for n in SCHEDULE]])
    cols.append(release_features(at_ms.astype(float), rel))
    return np.concatenate(cols, 1).astype(np.float32)


# ---------- jaringan kecil: latihan PyTorch, inferensi NumPy (GELU tanh di keduanya) ----------

def gelu(x):
    return 0.5 * x * (1 + np.tanh(math.sqrt(2 / math.pi) * (x + 0.044715 * x ** 3)))


def mlp(p: dict, prefix: str, x: np.ndarray, trace: list | None = None) -> np.ndarray:
    n = sum(1 for k in p if k.startswith(prefix + "W"))
    h = x
    for i in range(n):
        h = h @ p[f"{prefix}W{i}"] + p[f"{prefix}b{i}"]
        if i < n - 1:
            h = gelu(h)
        if trace is not None:
            trace.append(h)
    return h


def _export(net, prefix: str) -> dict:
    import torch
    lins = [m for m in net if isinstance(m, torch.nn.Linear)]
    out = {}
    for i, m in enumerate(lins):
        out[f"{prefix}W{i}"] = m.weight.detach().numpy().T.astype(np.float32).copy()
        out[f"{prefix}b{i}"] = m.bias.detach().numpy().astype(np.float32).copy()
    return out


def fit_judge(X: np.ndarray, y: np.ndarray, seed: int, epochs: int = 60, hidden: int = 32) -> dict:
    import torch
    import torch.nn.functional as F
    torch.manual_seed(seed)
    mu, sd = X.mean(0), X.std(0) + 1e-6
    Z = ((X - mu) / sd).astype(np.float32)
    n = len(Z)
    nv = max(1, min(max(50, int(n * 0.15)), n // 3))
    xt, yt = torch.tensor(Z[:-nv]), torch.tensor(y[:-nv], dtype=torch.long)
    xv, yv = torch.tensor(Z[-nv:]), torch.tensor(y[-nv:], dtype=torch.long)
    cnt = np.bincount(y[:-nv], minlength=3).astype(float)
    w = torch.tensor(np.clip(len(y[:-nv]) / (3 * np.maximum(cnt, 1)), 0, 3), dtype=torch.float32)
    net = torch.nn.Sequential(torch.nn.Linear(X.shape[1], hidden), torch.nn.GELU(approximate="tanh"),
                              torch.nn.Dropout(0.3), torch.nn.Linear(hidden, 16),
                              torch.nn.GELU(approximate="tanh"), torch.nn.Linear(16, 3))
    opt = torch.optim.AdamW(net.parameters(), 1e-3, weight_decay=1e-3)
    best, bl, bad = {k: v.clone() for k, v in net.state_dict().items()}, 1e9, 0
    g = torch.Generator().manual_seed(seed)
    for _ in range(epochs):
        net.train()
        for b in torch.randperm(len(xt), generator=g).split(128):
            opt.zero_grad()
            F.cross_entropy(net(xt[b]), yt[b], weight=w).backward()
            opt.step()
        net.eval()
        with torch.no_grad():
            vl = F.cross_entropy(net(xv), yv).item()
        if vl < bl - 1e-4:
            bl, bad, best = vl, 0, {k: v.clone() for k, v in net.state_dict().items()}
        else:
            bad += 1
            if bad >= 8:
                break
    net.load_state_dict(best)
    net.eval()
    return dict(_export(net, "W."), **{"mu": mu.astype(np.float32), "sd": sd.astype(np.float32)})


def judge_proba(j: dict, X: np.ndarray, trace: list | None = None) -> np.ndarray:
    from .nn_numpy import softmax
    z = mlp({k[2:]: v for k, v in j.items() if k.startswith("W.")}, "", (X - j["mu"]) / j["sd"], trace)
    return softmax(z)


def window(Xs: np.ndarray, idx: np.ndarray) -> np.ndarray:
    return np.concatenate([Xs[idx - l] for l in LAGS], 1).astype(np.float32)


def fit_guard(Z: np.ndarray, seed: int, epochs: int = 30) -> dict:
    import torch
    torch.manual_seed(seed)
    d = Z.shape[1]
    net = torch.nn.Sequential(torch.nn.Linear(d, 32), torch.nn.GELU(approximate="tanh"), torch.nn.Linear(32, 8),
                              torch.nn.GELU(approximate="tanh"), torch.nn.Linear(8, 32),
                              torch.nn.GELU(approximate="tanh"), torch.nn.Linear(32, d))
    opt = torch.optim.AdamW(net.parameters(), 1e-3, weight_decay=1e-4)
    zt = torch.tensor(Z)
    g = torch.Generator().manual_seed(seed)
    for _ in range(epochs):
        for b in torch.randperm(len(zt), generator=g).split(256):
            opt.zero_grad()
            ((net(zt[b]) - zt[b]) ** 2).mean().backward()
            opt.step()
    p = _export(net, "A.")
    err = guard_error(p, Z)
    p["limit"] = np.array([np.quantile(err, GUARD_Q)], np.float32)
    return p


def guard_error(g: dict, Z: np.ndarray, trace: list | None = None) -> np.ndarray:
    out = mlp({k[2:]: v for k, v in g.items() if k.startswith("A.")}, "", Z, trace)
    return ((out - Z) ** 2).mean(1)


# ---------- latihan ----------

def _hist(ds, rows, pt, pg, thr) -> dict:
    """Trade kedua otak beserta waktu selesainya (ms), untuk rekam jejak."""
    bar_t = ds["H1t"]
    end_ms = bar_t[np.minimum(ds["end"][rows], len(bar_t) - 1)] + HOUR
    return dict(end=end_ms.astype(np.float64), t_pnl=pnl_of(evaluate.policy(pt, thr), ds["net"][rows]),
                g_pnl=pnl_of(evaluate.policy(pg, thr), ds["net"][rows]),
                sess=session_of(ds["X"][ds["idx"][rows]]).astype(np.float64))


def fit(ds: dict, folds_t: dict, folds_g: dict, cfg: Config, log=print) -> dict:
    """Hakim dan penjaga dari peluang luar sampel kedua otak. Mengembalikan metrik per periode,
    peluang rangkaian per periode (untuk pengelola posisi) dan bobot akhir hakim dan penjaga."""
    thr = cfg.eval.threshold
    rel = releases()
    rows = np.concatenate([folds_t[k]["_te"] for k in ORDER])
    fold = np.concatenate([[k] * len(folds_t[k]["_te"]) for k in ORDER])
    pt = np.concatenate([folds_t[k]["_prob"] for k in ORDER])
    pg = np.concatenate([folds_g[k]["_prob"] for k in ORDER])
    hist = _hist(ds, rows, pt, pg, thr)
    at_ms = ds["t"][rows].astype(np.float64) + HOUR
    xraw = ds["X"][ds["idx"][rows]]
    X = inputs(pt, pg, xraw, at_ms, hist["sess"], hist, rel, thr)
    y = ds["y"][rows]
    splits = {s["name"]: s for s in evaluate.splits(len(ds["idx"]), ds["end"], ds["idx"], cfg.eval.folds, cfg.eval.holdout)}
    out, prob = {}, {}
    for n, k in enumerate(ORDER):
        te = fold == k
        r = rows[te]
        tr_rows = splits[k]["train"]
        sc = Scaler.fit(ds["X"][: ds["idx"][tr_rows[-1]] + 1])
        Xs = sc(ds["X"])
        g = fit_guard(window(Xs, ds["idx"][tr_rows]), cfg.train.seed + n)
        unknown = guard_error(g, window(Xs, ds["idx"][r])) > g["limit"][0]
        avg = (pt[te] + pg[te]) / 2
        if n == 0:
            pj, judged = avg, False
        else:
            start = ds["idx"][r[0]]
            trm = np.isin(fold, ORDER[:n]) & (ds["end"][rows] < start)
            js = [fit_judge(X[trm], y[trm], cfg.train.seed * 100 + n * 10 + j) for j in range(JUDGES)]
            pj, judged = np.mean([judge_proba(j, X[te]) for j in js], 0), True
        act = np.where(unknown, SKIP, evaluate.policy(pj, thr))
        m = evaluate.metrics(act, ds["net"][r], ds["gross"][r])
        part = {name: evaluate.metrics(evaluate.policy(p, thr), ds["net"][r], ds["gross"][r])
                for name, p in (("transformer", pt[te]), ("gru", pg[te]), ("average", avg))}
        out[k] = dict(stack=m, parts=part, judged=judged, guard_unknown=round(float(unknown.mean()), 4))
        prob[k] = dict(te=r, prob=np.where(unknown[:, None], np.array([1.0, 0, 0]), pj), act=act)
        log(f"[{k}] rangkaian: {m['trades']} trade, PF {evaluate.fmt(m['pf'])} | Transformer PF "
            f"{evaluate.fmt(part['transformer']['pf'])}, GRU PF {evaluate.fmt(part['gru']['pf'])}, "
            f"rata-rata PF {evaluate.fmt(part['average']['pf'])}, penjaga SKIP {unknown.mean():.1%}"
            + ("" if judged else " (wf1: belum ada hakim, memakai rata-rata)"))
    log("[final] latih hakim dan penjaga pada semua peluang luar sampel")
    judges = [fit_judge(X, y, cfg.train.seed * 100 + 90 + j) for j in range(JUDGES)]
    sc = Scaler.fit(ds["X"][: ds["idx"][-1] + 1])
    guard = fit_guard(window(sc(ds["X"]), ds["idx"]), cfg.train.seed + 99)
    keep = ORDER[-1]  # rekam jejak awal untuk serve: periode holdout (luar sampel)
    hm = fold == keep
    extra = {f"judge{j}.{k}": v for j, p in enumerate(judges) for k, v in p.items()}
    extra.update({f"guard.{k}": v for k, v in guard.items()})
    extra.update({f"hist.{k}": np.asarray(v[hm], np.float64) for k, v in hist.items()})
    return dict(periods=out, prob=prob, extra=extra, news=news_status(rel),
                trained_until=int(ds["t"][-1]))


# ---------- inferensi ----------

def split_members(members: list) -> tuple[list, list, dict]:
    t, g, extra = [], [], {}
    for p in members:
        if any(k.startswith(("judge", "guard.", "hist.")) for k in p):  # hakim, penjaga, rekam jejak
            extra = p
        elif "gru.Wz" in p:
            g.append(p)
        else:
            t.append(p)
    return t, g, extra


def parts(extra: dict) -> tuple[list, dict, dict]:
    judges = []
    j = 0
    while f"judge{j}.mu" in extra:
        judges.append({k.split(".", 1)[1]: v for k, v in extra.items() if k.startswith(f"judge{j}.")})
        j += 1
    guard = {k[6:]: v for k, v in extra.items() if k.startswith("guard.")}
    hist = {k[5:]: v for k, v in extra.items() if k.startswith("hist.")}
    return judges, guard, hist


def decide(frames: dict, fr: dict, i: int, x: np.ndarray, members: list, mean, std, cfg: Config, manifest: dict,
           costs=None, with_trace: bool = False) -> dict:
    """Keputusan rangkaian untuk candle terakhir yang sudah tutup (indeks i pada fr['H1'])."""
    from . import data
    from .nn_numpy import predict_proba
    from .train import sequences
    tm, gm, extra = split_members(members)
    judges, guard, hist = parts(extra)
    mc = cfg.model
    mt, mg = _cfg(mc, "transformer"), _cfg(mc, "gru")
    thr = cfg.eval.threshold
    pt_m = [predict_proba(p, x, mt)[0] for p in tm]
    pg_m = [predict_proba(p, x, mg)[0] for p in gm]
    pt, pg = np.mean(pt_m, 0), np.mean(pg_m, 0)
    Xraw, _, _ = features.h1_features(fr)
    Xs = np.clip((Xraw - mean) / std, -6, 6).astype(np.float32)
    gtrace: list = []
    err = float(guard_error(guard, window(Xs, np.array([i])), gtrace if with_trace else None)[0])
    limit = float(guard["limit"][0])
    unknown = err > limit
    # rekam jejak: holdout dari latihan + trade sesudah latihan yang hasilnya sudah diketahui
    h = _recent(fr, Xs, hist, tm, gm, mt, mg, cfg, costs or data.load_costs(), int(manifest.get("trained_until", 0)))
    at = np.array([float(fr["H1"][i, 0] + HOUR)])
    rel = releases()
    X = inputs(pt[None], pg[None], Xraw[i][None], at, session_of(Xraw[i][None]), h, rel, thr)
    jtrace: list = []
    pj = np.mean([judge_proba(j, X, jtrace if (with_trace and not n) else None)[0] for n, j in enumerate(judges)], 0)
    action = SKIP if unknown else int(evaluate.policy(pj[None], thr)[0])
    out = dict(transformer=pt, gru=pg, judge=pj, action=action, unknown=unknown, error=err, limit=limit,
               judge_inputs=X[0], transformer_members=pt_m, gru_members=pg_m, news=news_status(rel),
               track=dict(trades=int(np.sum(~np.isnan(h["t_pnl"])) + np.sum(~np.isnan(h["g_pnl"])))))
    if with_trace:
        out["trace"] = dict(guard=gtrace, judge=jtrace)
    return out


def _cfg(mc, arch):
    from dataclasses import replace
    return replace(mc, arch=arch)


def _recent(fr, Xs, hist, tm, gm, mt, mg, cfg, costs, trained_until, cap: int = 300) -> dict:
    """Tambahkan keputusan sesudah data latihan terakhir (model akhir belum melihatnya) yang
    hasilnya sudah selesai sebelum candle keputusan sekarang."""
    from . import labels
    from .nn_numpy import predict_proba
    from .train import sequences
    h = {k: np.asarray(v, np.float64) for k, v in hist.items()}
    if not {"end", "t_pnl", "g_pnl", "sess"} <= set(h):
        h = dict(end=np.zeros(0), t_pnl=np.zeros(0), g_pnl=np.zeros(0), sess=np.zeros(0))
    Xraw, atr, valid = features.h1_features(fr)
    T = cfg.model.seq_len
    valid = valid & (np.arange(len(Xraw)) >= features.WARMUP + T - 1)
    o = labels.outcomes(fr["H1"], atr, valid, cfg.label)
    t = fr["H1"][o["idx"], 0]
    end_ms = fr["H1"][np.minimum(o["end"], len(fr["H1"]) - 1), 0] + HOUR
    now = fr["H1"][-1, 0] + HOUR
    sel = np.flatnonzero((t > trained_until) & (end_ms <= now))[-cap:]
    if not len(sel):
        return h
    idx = o["idx"][sel]
    x = sequences(Xs, idx, T)
    pt = np.mean([predict_proba(p, x, mt) for p in tm], 0)
    pg = np.mean([predict_proba(p, x, mg) for p in gm], 0)
    net = labels.net(o, costs)[sel]
    thr = cfg.eval.threshold
    return dict(end=np.r_[h["end"], end_ms[sel]], t_pnl=np.r_[h["t_pnl"], pnl_of(evaluate.policy(pt, thr), net)],
                g_pnl=np.r_[h["g_pnl"], pnl_of(evaluate.policy(pg, thr), net)],
                sess=np.r_[h["sess"], session_of(Xraw[idx])])
