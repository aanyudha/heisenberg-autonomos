"""Rekaman aktivasi Mermaid untuk animasi di Mermaid Logic (1 Jan 2027).

Hanya membaca: memakai model aktif dan candle H1 terakhir yang sudah tutup, menghitung ulang
peluang dengan NumPy dan mencatat nilai neuron anggota pertama ensemble. Hasilnya tidak
dipakai oleh sinyal, runner atau aplikasi untuk keputusan apa pun (authority none).
"""
from __future__ import annotations

import time

import numpy as np

from . import evaluate, features, store
from .config import CLASSES, HOUR, Config
from .nn_numpy import _sig, heads, ln_fwd, predict_proba, softmax
from .pipeline import last_window


def _r(a, n=3):
    return np.round(np.asarray(a, dtype=np.float64), n).tolist()


def transformer_trace(p: dict, x: np.ndarray, mc) -> dict:
    """Embedding, attention dari candle terakhir (rata-rata kepala), feedforward dan keluaran tiap blok."""
    T = x.shape[1]
    h = x @ p["We"] + p["be"] + p["pos"][-T:]
    scale = 1 / np.sqrt(mc.d_model // mc.n_heads)
    blocks = []
    emb = h[0, -1]
    for l in range(mc.n_layers):
        a_in, _ = ln_fwd(h, p[f"{l}.ln1_g"], p[f"{l}.ln1_b"])
        q = heads(a_in @ p[f"{l}.Wq"] + p[f"{l}.bq"], mc.n_heads)
        k = heads(a_in @ p[f"{l}.Wk"] + p[f"{l}.bk"], mc.n_heads)
        v = heads(a_in @ p[f"{l}.Wv"] + p[f"{l}.bv"], mc.n_heads)
        A = softmax(q @ k.transpose(0, 1, 3, 2) * scale)
        o = (A @ v).transpose(0, 2, 1, 3).reshape(1, T, -1)
        h = h + o @ p[f"{l}.Wo"] + p[f"{l}.bo"]
        mid = h[0, -1].copy()
        f_in, _ = ln_fwd(h, p[f"{l}.ln2_g"], p[f"{l}.ln2_b"])
        r = np.maximum(f_in @ p[f"{l}.W1"] + p[f"{l}.b1"], 0)
        h = h + r @ p[f"{l}.W2"] + p[f"{l}.b2"]
        blocks.append(dict(attention=_r(A[0, :, -1, :].mean(0), 4), mid=_r(mid), ff=_r(r[0, -1]), out=_r(h[0, -1])))
    hf, _ = ln_fwd(h, p["lnf_g"], p["lnf_b"])
    logits = hf[0, -1] @ p["Wout"] + p["bout"]
    return dict(embedding=_r(emb), blocks=blocks, final=_r(hf[0, -1]), probabilities=_r(softmax(logits), 4))


def gru_trace(p: dict, x: np.ndarray, mc) -> dict:
    """Memori h setiap candle dan rata-rata gerbang z (pertahankan memori) dan r (pakai memori lama)."""
    xz, xr, xn = (x[0] @ p[f"gru.W{g}"] + p[f"gru.b{g}"] for g in ("z", "r", "n"))
    h = np.zeros(mc.gru_hidden, x.dtype)
    hs, zs, rs = [], [], []
    for t in range(x.shape[1]):
        z = _sig(xz[t] + h @ p["gru.Uz"])
        r = _sig(xr[t] + h @ p["gru.Ur"])
        n = np.tanh(xn[t] + r * (h @ p["gru.Un"] + p["gru.bun"]))
        h = (1 - z) * n + z * h
        hs.append(h.copy()); zs.append(float(z.mean())); rs.append(float(r.mean()))
    hf, _ = ln_fwd(h[None], p["lnf_g"], p["lnf_b"])
    logits = hf[0] @ p["Wout"] + p["bout"]
    return dict(memory=_r(np.stack(hs), 3), keep=_r(zs), reuse=_r(rs), final=_r(hf[0]),
                probabilities=_r(softmax(logits), 4))


def trace(frames: dict, mid: str | None = None, now_ms: int | None = None) -> dict:
    from dataclasses import replace
    members, mean, std, manifest = store.load_members(mid)
    cfg = Config.from_dict(manifest["config"])
    now_ms = now_ms or int(time.time() * 1000)
    x, fr, i = last_window(frames, cfg, mean, std, now_ms)
    mc = cfg.model
    nets, parts = {}, None
    if mc.arch == "stack":
        from . import stack
        tm, gm, _ = stack.split_members(members)
        mt, mg = replace(mc, arch="transformer"), replace(mc, arch="gru")
        nets = dict(transformer=transformer_trace(tm[0], x, mt), gru=gru_trace(gm[0], x, mg))
        d = stack.decide(frames, fr, i, x, members, mean, std, cfg, manifest, with_trace=True)
        avg, action = d["judge"], d["action"]
        probs = {"transformer": [_r(p, 4) for p in d["transformer_members"]],
                 "gru": [_r(p, 4) for p in d["gru_members"]]}
        parts = dict(
            transformer=_r(d["transformer"], 4), gru=_r(d["gru"], 4), judge=_r(d["judge"], 4),
            guard=dict(error=round(d["error"], 4), limit=round(d["limit"], 4), unknown=bool(d["unknown"]),
                       code=_r(d["trace"]["guard"][1][0])),
            judge_inputs=dict(names=list(stack.INPUTS), values=_r(d["judge_inputs"], 4),
                              hidden=[_r(h[0]) for h in d["trace"]["judge"][:-1]]),
            news=d["news"], track=d["track"])
    else:
        ps = [predict_proba(p, x, mc)[0] for p in members]
        avg = np.mean(ps, axis=0)
        action = int(evaluate.policy(avg[None], cfg.eval.threshold)[0])
        nets = {mc.arch: gru_trace(members[0], x, mc) if mc.arch == "gru" else transformer_trace(members[0], x, mc)}
        probs = {mc.arch: [_r(p, 4) for p in ps]}
    T = mc.seq_len
    h1 = fr["H1"][len(fr["H1"]) - T:]
    raw, _, _ = features.h1_features(fr)
    return dict(
        mode="shadow", authority="none", purpose="animation", model=manifest["id"], arch=mc.arch,
        eligible=bool(manifest["gate"]["eligible"]),
        shape=dict(seq_len=T, features=int(x.shape[2]), d_model=mc.d_model, d_ff=mc.d_ff, n_layers=mc.n_layers,
                   n_heads=mc.n_heads, gru_hidden=mc.gru_hidden),
        decisionTime=int(fr["H1"][-1, 0] + HOUR), generatedAt=now_ms,
        candles=[[int(r[0]), float(r[1]), float(r[2]), float(r[3]), float(r[4])] for r in h1],
        inputs=dict(names=list(features.NAMES)[: raw.shape[1]], last=_r(raw[i], 5), scaled=_r(x[0, -1])),
        members=probs, probabilities={c: round(float(avg[k]), 4) for k, c in enumerate(CLASSES)},
        threshold=cfg.eval.threshold, action=CLASSES[action], nets=nets, parts=parts,
    )
