"""Mermaid mengelola posisi terbuka: tahan, rapatkan SL, atau tutup (31 Des 2026).

Diminta pemilik: bila sumber C dipilih, Position protection diganti dua gaya,
"amankan untung kecil lebih cepat" (safe) dan "tahan demi untung besar" (big).
Setiap candle H1 selesai Mermaid menimbang peluang lanjut ke TP vs berbalik ke SL,
untung/rugi berjalan, sisa jarak ke SL/TP, volatilitas, tren dan lama posisi, lalu
memilih aksi dengan nilai harapan tertinggi menurut gayanya.

Aturan keras: SL di broker tidak pernah dilonggarkan, TP tidak digeser, modul ini
tidak punya jalur order. Gaya hanya boleh dipakai bila lolos uji (`gate`); selama
belum lolos aplikasi tetap memakai Fixed SL/TP.

Pembanding memakai aturan demo yang sebenarnya: posisi ditahan sampai SL atau TP
(tanpa batas 6 candle seperti label), satu posisi sekaligus, biaya dan swap pemilik.
"""
from __future__ import annotations

import hashlib
import io
import json
import time
from dataclasses import replace
from pathlib import Path

import numpy as np

from . import data, evaluate, features
from .config import BUY, HOUR, PIP, SELL, SKIP, Config, data_dir

ACTIONS = ("hold", "tighten", "close")
STYLES = ("safe", "big")
BASELINES = ("fixed", "breakEven", "trailing", "time", "invalidation")
MAX_BARS = 24 * 30  # posisi yang belum kena SL/TP setelah 30 hari ditutup di close (jarang)
FOLDER = "manage-v1"
LOCK_ATR = 1.0  # "rapatkan": SL ke close - 1 x ATR saat ini (tidak pernah melonggar)
STATE_NAMES = ("r_now", "r_mfe", "r_mae", "to_stop", "to_take", "bars", "atr_ratio",
               "p_side", "p_opp", "p_skip", "side")


# ---------- prediksi luar sampel ----------

def oos(frames: dict, cfg: Config, backend: str = "torch", log=print) -> dict:
    """Peluang luar sampel per keputusan dari walk-forward + holdout (model tiap lipatan
    hanya melihat data sebelum lipatannya)."""
    costs = data.load_costs()
    ds = evaluate.dataset(frames, cfg, costs)
    folds = evaluate.run_folds(ds, cfg, backend, log, calibrate=True)
    out = dict(seed=cfg.train.seed, fingerprint=_fp(frames), folds={})
    for k in sorted(folds):
        f = folds[k]
        out["folds"][k] = dict(te=np.asarray(f["_te"]), prob=np.asarray(f["_prob"], dtype=np.float32))
    return out


def save_oos(o: dict, path: Path) -> None:
    arrays = {}
    for k, f in o["folds"].items():
        arrays[f"{k}:te"], arrays[f"{k}:prob"] = f["te"], f["prob"]
    buf = io.BytesIO()
    np.savez(buf, **arrays)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(buf.getvalue())
    path.with_suffix(".json").write_text(json.dumps(dict(seed=o["seed"], fingerprint=o["fingerprint"],
                                                         folds=sorted(o["folds"]))), encoding="utf-8")


def load_oos(path: Path) -> dict:
    meta = json.loads(path.with_suffix(".json").read_text(encoding="utf-8"))
    z = np.load(path, allow_pickle=False)
    return dict(seed=meta["seed"], fingerprint=meta["fingerprint"],
                folds={k: dict(te=z[f"{k}:te"], prob=z[f"{k}:prob"]) for k in meta["folds"]})


def _fp(frames: dict) -> str:
    h = hashlib.sha256()
    h.update(np.ascontiguousarray(frames["H1"]).tobytes())
    return h.hexdigest()[:16]


# ---------- pasar dan biaya ----------

class Market:
    """Candle H1, ATR, fitur pasar, peluang Mermaid per candle, biaya pemilik."""

    def __init__(self, frames: dict, costs, prob_bar: np.ndarray | None = None):
        self.b = frames["H1"]
        self.t, self.o, self.h, self.l, self.c = self.b.T
        X, atr, _ = features.h1_features(frames)
        self.X, self.Xm, self.atr = X, features.mirror(X), atr
        self.n = len(self.b)
        self.round_trip = float(costs.round_trip)
        self.swap = {1: float(costs.swap_long), -1: float(costs.swap_short)}
        self.prob = prob_bar if prob_bar is not None else np.full((self.n, 3), np.nan, dtype=np.float32)

    def prob_at(self, j: int) -> np.ndarray:
        """Peluang terakhir yang diketahui sampai candle j (dibawa maju melewati celah)."""
        for k in range(j, max(-1, j - 12), -1):
            if not np.isnan(self.prob[k, 0]):
                return self.prob[k]
        return np.array([1.0, 0.0, 0.0], dtype=np.float32)

    def net(self, side: int, entry: float, exit_: float, j_entry: int, j_exit: int, at_open: bool) -> float:
        """Pip bersih satu trade: kotor - biaya pulang pergi - swap per jam terbuka."""
        end = self.t[j_exit] + (0 if at_open else HOUR)
        hours = max(1.0, (end - self.t[j_entry]) / HOUR)
        return (exit_ - entry) * side / PIP - self.round_trip - hours * self.swap[side]


def prob_bars(ds: dict, o: dict, n: int) -> np.ndarray:
    pb = np.full((n, 3), np.nan, dtype=np.float32)
    for f in o["folds"].values():
        pb[ds["idx"][f["te"]]] = f["prob"]
    return pb


def periods(ds: dict, o: dict) -> dict:
    """Rentang candle [awal, akhir] tiap lipatan luar sampel."""
    return {k: (int(ds["idx"][f["te"][0]]), int(ds["idx"][f["te"][-1]])) for k, f in o["folds"].items()}


def walk(m: Market, j: int, side: int, entry: float, stop: float, take: float, j_entry: int):
    """Jalankan candle j dengan SL/TP tetap. Kembalikan (harga keluar, alasan, di_open) atau None."""
    o, h, l = m.o[j], m.h[j], m.l[j]
    if j > j_entry and (o - stop) * side <= 0:
        return o, "gap", True
    if j > j_entry and (o - take) * side >= 0:
        return o, "take", True
    if (l <= stop) if side > 0 else (h >= stop):
        return stop, "stop", False
    if (h >= take) if side > 0 else (l <= take):
        return take, "take", False
    return None


def finish(m: Market, j: int, side: int, entry: float, stop: float, take: float, j_entry: int):
    """Tahan dengan SL/TP tetap mulai candle j sampai kena: (pip bersih, candle keluar).
    None bila data habis sebelum kena."""
    for k in range(j, min(m.n, j_entry + MAX_BARS)):
        r = walk(m, k, side, entry, stop, take, j_entry)
        if r is not None:
            return m.net(side, entry, r[0], j_entry, k, r[2]), k
    k = j_entry + MAX_BARS - 1
    if k < m.n:
        return m.net(side, entry, m.c[k], j_entry, k, False), k
    return None


# ---------- keadaan posisi untuk Mermaid ----------

def state(m: Market, j: int, side: int, entry: float, stop: float, take: float, risk: float,
          mfe: float, mae: float, j_entry: int, atr0: float) -> np.ndarray:
    c = m.c[j]
    p = m.prob_at(j)
    ps, po = (p[BUY], p[SELL]) if side > 0 else (p[SELL], p[BUY])
    s = np.array([
        (c - entry) * side / risk, mfe / risk, mae / risk,
        (c - stop) * side / risk, (take - c) * side / risk,
        (j - j_entry + 1) / 24.0, m.atr[j] / max(atr0, 1e-10),
        ps, po, p[SKIP], float(side)], dtype=np.float32)
    x = m.X[j] if side > 0 else m.Xm[j]  # fitur pasar dilihat dari sisi posisi
    return np.r_[s, x].astype(np.float32)


def tightened(m: Market, j: int, side: int, stop: float) -> float | None:
    new = m.c[j] - side * LOCK_ATR * m.atr[j]
    return new if (new - stop) * side > 0.05 * m.atr[j] else None


def utility(r: np.ndarray, style: str) -> np.ndarray:
    """safe: untung di atas 0,5R dihargai seperempat, jadi mengunci untung kecil lebih menarik.
    big: nilai apa adanya (mengejar untung besar)."""
    if style == "safe":
        return np.minimum(r, 0.5) + 0.25 * np.maximum(r - 0.5, 0)
    return r


def samples(m: Market, lo: int, hi: int, seed: int = 0, explore: float = 0.3):
    """Keadaan latihan dari setiap sinyal Mermaid di candle [lo, hi]. Jalur dijalankan dengan
    perilaku acak (kadang rapatkan SL) supaya keadaan setelah SL dirapatkan ikut dipelajari.
    Label: hasil akhir (R bersih) bila tahan, rapatkan atau tutup sekarang lalu ditahan."""
    rng = np.random.default_rng(seed)
    act = evaluate.policy(np.nan_to_num(m.prob[lo:hi + 1], nan=0.0) + np.array([1e-9, 0, 0]), 0.45)
    X, Y, V, E = [], [], [], []
    for off in np.flatnonzero(act != SKIP):
        i = lo + off
        if i + 2 >= m.n or np.isnan(m.prob[i, 0]):
            continue
        side = 1 if act[off] == BUY else -1
        j0, entry = i + 1, m.o[i + 1]
        risk = 1.5 * m.atr[i]
        stop, take = entry - side * risk, entry + side * 2 * risk
        mfe = mae = 0.0
        for j in range(j0, min(m.n - 1, j0 + MAX_BARS - 1)):
            if walk(m, j, side, entry, stop, take, j0) is not None:
                break
            mfe = max(mfe, ((m.h[j] if side > 0 else m.l[j]) - entry) * side)
            mae = min(mae, ((m.l[j] if side > 0 else m.h[j]) - entry) * side)
            hold = finish(m, j + 1, side, entry, stop, take, j0)
            if hold is None:
                break
            close = m.net(side, entry, m.o[j + 1], j0, j + 1, True)
            t = tightened(m, j, side, stop)
            tight = finish(m, j + 1, side, entry, t, take, j0) if t is not None else hold
            if tight is None:
                break
            X.append(state(m, j, side, entry, stop, take, risk, mfe, mae, j0, m.atr[i]))
            Y.append(np.array([hold[0], tight[0], close]) / (risk / PIP))
            V.append(t is not None)
            E.append(max(hold[1], tight[1]))  # candle terakhir yang dipakai label, untuk purging
            if t is not None and rng.random() < explore:
                stop = t
    if not X:
        return np.zeros((0, len(STATE_NAMES) + len(features.NAMES)), np.float32), np.zeros((0, 3)), np.zeros(0, bool), np.zeros(0, int)
    return np.array(X), np.array(Y), np.array(V), np.array(E)


# ---------- jaringan saraf kecil: perkiraan nilai tiap aksi ----------

def fit_net(X: np.ndarray, U: np.ndarray, seed: int, epochs: int = 40, log=None) -> dict:
    """MLP 2 lapis tersembunyi (64, 32), dilatih backpropagation (Adam, Huber) untuk
    memperkirakan nilai gaya (utilitas R) bila tahan, rapatkan atau tutup."""
    import torch
    torch.manual_seed(seed)
    rng = np.random.default_rng(seed)
    mean, std = X.mean(0), X.std(0) + 1e-6
    Xs = np.clip((X - mean) / std, -6, 6).astype(np.float32)
    n = len(Xs)
    perm = rng.permutation(n)
    cut = int(n * 0.85)
    tr, va = perm[:cut], perm[cut:]
    d = X.shape[1]
    net = torch.nn.Sequential(torch.nn.Linear(d, 64), torch.nn.GELU(approximate="tanh"), torch.nn.Dropout(0.1),
                              torch.nn.Linear(64, 32), torch.nn.GELU(approximate="tanh"), torch.nn.Linear(32, 3))
    opt = torch.optim.Adam(net.parameters(), lr=2e-3, weight_decay=1e-4)
    xt, yt = torch.from_numpy(Xs), torch.from_numpy(U.astype(np.float32))
    best, best_state, wait = np.inf, None, 0
    for ep in range(epochs):
        net.train()
        for b in np.array_split(rng.permutation(tr), max(1, len(tr) // 256)):
            opt.zero_grad()
            loss = torch.nn.functional.huber_loss(net(xt[b]), yt[b], delta=1.0)
            loss.backward()
            opt.step()
        net.eval()
        with torch.no_grad():
            v = float(torch.nn.functional.huber_loss(net(xt[va]), yt[va], delta=1.0)) if len(va) else 0.0
        if v < best - 1e-5:
            best, wait = v, 0
            best_state = {k: t.detach().clone() for k, t in net.state_dict().items()}
        else:
            wait += 1
            if wait >= 6:
                break
    net.load_state_dict(best_state)
    params = {k: t.numpy().astype(np.float32) for k, t in best_state.items()}
    return dict(params=params, mean=mean.astype(np.float32), std=std.astype(np.float32), loss=best, epochs=ep + 1)


def _gelu(x):
    return 0.5 * x * (1 + np.tanh(0.7978845608 * (x + 0.044715 * x ** 3)))


def predict(nets: list, x: np.ndarray) -> np.ndarray:
    """Rata-rata ensemble, numpy murni (serve tidak butuh torch)."""
    out = []
    for n in nets:
        p = n["params"]
        z = np.clip((x - n["mean"]) / n["std"], -6, 6)
        z = _gelu(z @ p["0.weight"].T + p["0.bias"])
        z = _gelu(z @ p["3.weight"].T + p["3.bias"])
        out.append(z @ p["5.weight"].T + p["5.bias"])
    return np.mean(out, axis=0)


MARGIN = 0.05  # aksi selain tahan harus lebih baik minimal 0,05R, supaya tidak gelisah


def choose(values: np.ndarray, can_tighten: bool) -> int:
    v = values.copy()
    if not can_tighten:
        v[1] = -np.inf
    best = int(np.argmax(v))
    return best if best == 0 or v[best] > v[0] + MARGIN else 0


# ---------- simulasi berurutan dengan aturan demo ----------

def simulate(m: Market, lo: int, hi: int, policy: str, nets: list | None = None) -> list[dict]:
    """Satu posisi sekaligus; masuk di open candle berikutnya setelah sinyal Mermaid di [lo, hi].
    policy: fixed, breakEven, trailing, time, invalidation, atau mermaid (pakai nets)."""
    act = evaluate.policy(np.nan_to_num(m.prob, nan=0.0) + np.array([1e-9, 0, 0]), 0.45)
    trades, i = [], lo
    while i <= hi:
        if act[i] == SKIP or np.isnan(m.prob[i, 0]) or i + 2 >= m.n:
            i += 1
            continue
        side = 1 if act[i] == BUY else -1
        j0, entry = i + 1, m.o[i + 1]
        risk = 1.5 * m.atr[i]
        stop, take = entry - side * risk, entry + side * 2 * risk
        mfe = mae = 0.0
        res, j, moves = None, j0, 0
        while j < m.n and j < j0 + MAX_BARS:
            r = walk(m, j, side, entry, stop, take, j0)
            if r is not None:
                res = (m.net(side, entry, r[0], j0, j, r[2]), j, r[1])
                break
            mfe = max(mfe, ((m.h[j] if side > 0 else m.l[j]) - entry) * side)
            mae = min(mae, ((m.l[j] if side > 0 else m.h[j]) - entry) * side)
            if j + 1 >= m.n:
                break
            out = False
            if policy in ("breakEven", "trailing") and mfe >= risk:
                new = entry + side * (mfe - risk if policy == "trailing" and mfe >= 1.5 * risk else 0.0)
                if (new - stop) * side > 0:
                    stop, moves = new, moves + 1
            elif policy == "time" and j - j0 + 1 >= 24:
                out = True
            elif policy == "invalidation":
                p = m.prob_at(j)
                if p[BUY if side < 0 else SELL] >= 0.45 and p[BUY if side < 0 else SELL] > p[SKIP]:
                    out = True
            elif policy == "mermaid":
                t = tightened(m, j, side, stop)
                a = choose(predict(nets, state(m, j, side, entry, stop, take, risk, mfe, mae, j0, m.atr[i])[None])[0],
                           t is not None)
                if a == 2:
                    out = True
                elif a == 1:
                    stop, moves = t, moves + 1
            if out:
                res = (m.net(side, entry, m.o[j + 1], j0, j + 1, True), j + 1, "manage")
                break
            j += 1
        if res is None:
            if j >= j0 + MAX_BARS and j - 1 < m.n:
                res = (m.net(side, entry, m.c[j - 1], j0, j - 1, False), j - 1, "max")
            else:
                break  # data habis, posisi masih terbuka: tidak dihitung
        pips, end, why = res
        trades.append(dict(entry=int(j0), exit=int(end), side=side, pips=float(pips), r=float(pips / (risk / PIP)),
                           reason=why, moves=moves))
        i = max(i + 1, end)
    return trades


def summary(trades: list[dict]) -> dict:
    p = np.array([t["pips"] for t in trades]) if trades else np.zeros(0)
    win, loss = p[p > 0].sum(), -p[p < 0].sum()
    reasons = {}
    for t in trades:
        reasons[t["reason"]] = reasons.get(t["reason"], 0) + 1
    return dict(trades=len(p), pips=round(float(p.sum()), 1), gain=round(float(win), 1), loss=round(float(loss), 1),
                pf=round(float(win / loss), 3) if loss > 0 else None,
                win=round(float((p > 0).mean()), 3) if len(p) else None,
                avg_r=round(float(np.mean([t["r"] for t in trades])), 3) if trades else None,
                buy=sum(t["side"] > 0 for t in trades), sell=sum(t["side"] < 0 for t in trades),
                hours=round(float(np.mean([t["exit"] - t["entry"] + 1 for t in trades])), 1) if trades else None,
                reasons=reasons)


# ---------- uji walk-forward dan syarat lolos ----------

ORDER = ("wf1", "wf2", "wf3", "wf4", "holdout")
RUN_SEEDS = (11, 22, 33)
ENSEMBLE = 3
MIN_STATES = 200  # lebih sedikit dari ini: gaya tidak dilatih untuk periode itu


def train_style(X, Y, V, style: str, seed: int, log=None) -> list:
    U = utility(Y, style)
    U[~V, 1] = U[~V, 0]  # rapatkan tidak mungkin: sama dengan tahan
    return [fit_net(X, U, seed * 100 + e) for e in range(ENSEMBLE)]


def walkforward(m: Market, per: dict, seeds=RUN_SEEDS, log=print) -> dict:
    """Pengelola dilatih hanya dari lipatan sebelumnya (label yang selesai sebelum lipatan uji),
    lalu diuji berurutan dengan aturan demo. wf1 hanya bahan latihan (belum ada data lebih awal)."""
    S = {}
    for k in ORDER:
        lo, hi = per[k]
        S[k] = samples(m, lo, hi, seed=7)
        log(f"[{k}] {len(S[k][0])} keadaan posisi untuk latihan")
    out = dict(periods={}, runs={s: {st: {} for st in STYLES} for s in seeds})
    for n, k in enumerate(ORDER[1:], start=1):
        lo, hi = per[k]
        parts = [S[q] for q in ORDER[:n]]
        X = np.concatenate([p[0] for p in parts]); Y = np.concatenate([p[1] for p in parts])
        V = np.concatenate([p[2] for p in parts]); E = np.concatenate([p[3] for p in parts])
        keep = E < lo
        X, Y, V = X[keep], Y[keep], V[keep]
        base = {b: summary(simulate(m, lo, hi, b)) for b in BASELINES}
        out["periods"][k] = dict(train_states=int(len(X)), baselines=base)
        log(f"[{k}] Fixed: {base['fixed']['trades']} trade, PF {base['fixed']['pf']}, {base['fixed']['pips']} pip")
        for s in seeds:
            for st in STYLES:
                if len(X) < MIN_STATES:
                    r = dict(summary([]), skipped="TOO_FEW_STATES")
                    out["runs"][s][st][k] = r
                    continue
                nets = train_style(X, Y, V, st, s)
                r = summary(simulate(m, lo, hi, "mermaid", nets))
                out["runs"][s][st][k] = r
                log(f"[{k}] seed {s} {st}: {r['trades']} trade, PF {r['pf']}, {r['pips']} pip")
    out["gate"] = {st: gate(out, st) for st in STYLES}
    return out


def gate(res: dict, style: str) -> dict:
    """Lolos bila pada SETIAP ulangan: (1) total pip bersih mengalahkan Fixed dan semua mode lain
    dan PF total > 1, (2) lebih baik dari Fixed di minimal 3 dari 4 periode."""
    ks = [k for k in ORDER[1:] if k in res["periods"]]
    tot = {b: sum(res["periods"][k]["baselines"][b]["pips"] for k in ks) for b in BASELINES}
    best = max(tot, key=tot.get)
    reasons, runs = [], []
    for s, r in res["runs"].items():
        rr = r[style]
        pips = sum(rr[k]["pips"] for k in ks)
        wins = sum(rr[k]["pips"] > res["periods"][k]["baselines"]["fixed"]["pips"] for k in ks)
        g = sum(rr[k]["gain"] for k in ks); l = sum(rr[k]["loss"] for k in ks)
        pf = g / l if l > 0 else None
        runs.append(dict(seed=s, pips=round(pips, 1), pf=round(pf, 3) if pf else None, wins_vs_fixed=int(wins)))
        if any(rr[k].get("skipped") for k in ks):
            reasons.append(f"ulangan {s}: data latihan terlalu sedikit di sebagian periode")
        if pips <= tot[best]:
            reasons.append(f"ulangan {s}: {pips:.0f} pip tidak mengalahkan {best} ({tot[best]:.0f} pip)")
        if not (pf and pf > 1):
            reasons.append(f"ulangan {s}: PF total {pf if pf is None else round(pf, 2)} tidak > 1")
        if wins < 3:
            reasons.append(f"ulangan {s}: lebih baik dari Fixed hanya di {wins}/{len(ks)} periode")
    return dict(eligible=not reasons, reasons=reasons, runs=runs,
                baselines={b: round(v, 1) for b, v in tot.items()}, best_baseline=best)



# ---------- model akhir, simpan dan muat ----------

def _dir() -> Path:
    d = data_dir() / FOLDER
    d.mkdir(parents=True, exist_ok=True)
    return d


def save(styles: dict, manifest: dict) -> dict:
    """styles: {gaya: [net, ...]}. latest.json hanya pindah bila gaya yang lolos tidak berkurang
    dibanding model aktif (aturan yang sama dengan model sinyal)."""
    arrays = {}
    for st, nets in styles.items():
        for e, n in enumerate(nets):
            for k, v in n["params"].items():
                arrays[f"{st}:{e}:{k}"] = v
            arrays[f"{st}:{e}:mean"], arrays[f"{st}:{e}:std"] = n["mean"], n["std"]
    buf = io.BytesIO()
    np.savez(buf, **arrays)
    blob = buf.getvalue()
    sha = hashlib.sha256(blob).hexdigest()
    mid = sha[:12]
    d = _dir()
    (d / f"{mid}.npz").write_bytes(blob)
    manifest = dict(manifest, id=mid, sha256=sha, created=int(time.time() * 1000))
    active = active_manifest()
    passed = lambda m: sum(bool(m["gate"][s]["eligible"]) for s in STYLES) if m else -1
    activate = active is None or passed(manifest) >= passed(active)
    manifest["activated"], manifest["kept"] = activate, None if activate else active["id"]
    (d / f"{mid}.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    (d / "trained.json").write_text(json.dumps({"id": mid}), encoding="utf-8")
    if activate:
        (d / "latest.json").write_text(json.dumps({"id": mid}), encoding="utf-8")
    return manifest


def active_manifest() -> dict | None:
    d = _dir()
    f = d / "latest.json"
    if not f.is_file():
        return None
    mid = json.loads(f.read_text(encoding="utf-8"))["id"]
    m = d / f"{mid}.json"
    return json.loads(m.read_text(encoding="utf-8")) if mid.isalnum() and m.is_file() else None


def load() -> tuple[dict, dict]:
    m = active_manifest()
    if m is None:
        raise FileNotFoundError("NO_MANAGER")
    blob = (_dir() / f"{m['id']}.npz").read_bytes()
    if hashlib.sha256(blob).hexdigest() != m["sha256"]:
        raise ValueError("MODEL_INTEGRITY")
    z = np.load(io.BytesIO(blob), allow_pickle=False)
    styles: dict = {}
    for key in z.files:
        st, e, name = key.split(":", 2)
        net = styles.setdefault(st, {}).setdefault(int(e), dict(params={}))
        if name in ("mean", "std"):
            net[name] = z[key]
        else:
            net["params"][name] = z[key]
    return {st: [v[e] for e in sorted(v)] for st, v in styles.items()}, m


def train_all(frames: dict, ds: dict, folds: dict, cfg: Config, entry_model: str | None = None,
              log=print, seeds=RUN_SEEDS) -> dict:
    """Dipanggil setelah latihan model sinyal: memakai peluang luar sampel lipatannya untuk
    menguji gaya (walk-forward) lalu melatih pengelola akhir dari semua lipatan."""
    o = dict(folds={k: dict(te=np.asarray(folds[k]["_te"]), prob=np.asarray(folds[k]["_prob"], dtype=np.float32))
                    for k in ORDER if k in folds})
    m = Market(frames, ds["costs"], prob_bars(ds, o, len(frames["H1"])))
    per = periods(ds, o)
    log("[manage] uji gaya Mermaid dengan aturan demo (tahan sampai SL/TP, satu posisi)")
    res = walkforward(m, per, seeds=seeds, log=log)
    parts = [samples(m, *per[k], seed=7) for k in ORDER]
    X = np.concatenate([p[0] for p in parts]); Y = np.concatenate([p[1] for p in parts])
    V = np.concatenate([p[2] for p in parts])
    if len(X) < MIN_STATES:
        raise ValueError("TOO_FEW_STATES")
    styles = {st: train_style(X, Y, V, st, seeds[0]) for st in STYLES}
    manifest = save(styles, dict(
        version=1, kind="mermaid_py.manage", entry_model=entry_model, states=int(len(X)),
        features=list(STATE_NAMES) + list(features.NAMES), lock_atr=LOCK_ATR, margin=MARGIN,
        rules=dict(stop_atr=1.5, reward_r=2.0, hold="until SL/TP", positions=1, max_bars=MAX_BARS),
        costs=dict(round_trip=m.round_trip, swap_long=m.swap[1], swap_short=m.swap[-1]),
        periods=res["periods"], runs=res["runs"], gate=res["gate"]))
    for st in STYLES:
        g = manifest["gate"][st]
        log(f"[manage] gaya {st}: {'LOLOS' if g['eligible'] else 'BELUM LOLOS'}" +
            "".join(f"\n  - {r}" for r in g["reasons"][:4]))
    return manifest


# ---------- keputusan langsung untuk posisi demo ----------

def decide(frames: dict, prob: list | np.ndarray, side: int, entry: float, stop: float, take: float,
           risk: float, opened_ms: int, style: str) -> dict:
    """Saran untuk candle H1 terakhir yang sudah tutup. Tanpa wewenang order: aplikasi
    memeriksa ulang dan hanya boleh merapatkan SL atau menutup posisi."""
    if style not in STYLES or side not in (1, -1) or not (risk > 0):
        raise ValueError("BAD_POSITION")
    nets, man = load()
    m = Market(frames, _Costs(man["costs"]))
    j = m.n - 1
    j0 = int(np.searchsorted(m.t, opened_ms - HOUR + 1))  # candle tempat posisi dibuka
    if not 0 < j0 <= j:
        raise ValueError("POSITION_TOO_NEW")
    m.prob[j] = np.asarray(prob, dtype=np.float32)
    hi = m.h[j0:j + 1].max(); lo = m.l[j0:j + 1].min()
    mfe = max(0.0, ((hi if side > 0 else lo) - entry) * side)
    mae = min(0.0, ((lo if side > 0 else hi) - entry) * side)
    x = state(m, j, side, entry, stop, take, risk, mfe, mae, j0, m.atr[j0 - 1])
    t = tightened(m, j, side, stop)
    values = predict(nets[style], x[None])[0]
    a = choose(values, t is not None)
    g = man["gate"][style]
    return dict(action=ACTIONS[a], stop=float(t) if a == 1 else None, values=[round(float(v), 4) for v in values],
                style=style, eligible=bool(g["eligible"]), reasons=g["reasons"], model=man["id"],
                bar=int(m.t[j] + HOUR), authority="none")


class _Costs:
    def __init__(self, c: dict):
        self.round_trip, self.swap_long, self.swap_short = c["round_trip"], c["swap_long"], c["swap_short"]
