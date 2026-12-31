"""Walk-forward + holdout dengan biaya, pembanding boosting dan arah acak, serta gerbang PF > 1.

Pembagian waktu (kronologis, tanpa acak):
    |---- 80% pengembangan: 5 potong ----|-- 20% holdout --|
    lipatan k: latih potong 0..k, uji potong k+1          (4 lipatan berkembang)
    holdout  : latih seluruh pengembangan, uji sekali saja
Purge: sampel latih yang trade-nya baru selesai pada/sesudah keputusan uji pertama
dibuang, supaya label latih tidak mengintip periode uji.
"""
from __future__ import annotations

import numpy as np

from . import features, labels
from .config import BUY, CLASSES, SELL, SKIP, Config, Costs
from .train import Scaler, fit, sequences


def dataset(frames: dict, cfg: Config, costs: Costs) -> dict:
    X, atr, valid = features.h1_features(frames)
    T = cfg.model.seq_len
    valid = valid & (np.arange(len(X)) >= features.WARMUP + T - 1)
    out = labels.outcomes(frames["H1"], atr, valid, cfg.label)
    y = labels.label(out, cfg.label)
    return dict(X=X, idx=out["idx"], end=out["end"], y=y, net=labels.net(out, costs),
                gross=out["gross"], reason=out["reason"], t=frames["H1"][out["idx"], 0],
                atr=atr, costs=costs)


def splits(n: int, end: np.ndarray, idx: np.ndarray, folds: int, holdout: float) -> list[dict]:
    hs = int(n * (1 - holdout))
    cuts = np.linspace(0, hs, folds + 2).astype(int)
    out = []
    for k in range(folds):
        test = np.arange(cuts[k + 1], cuts[k + 2])
        train = np.arange(0, cuts[k + 1])
        train = train[end[train] < idx[test[0]]]
        out.append(dict(name=f"wf{k + 1}", train=train, test=test))
    test = np.arange(hs, n)
    train = np.arange(0, hs)
    out.append(dict(name="holdout", train=train[end[train] < idx[test[0]]], test=test))
    return out


def policy(prob: np.ndarray, threshold: float) -> np.ndarray:
    """BUY/SELL hanya bila peluang sisi itu >= ambang dan melebihi SKIP; selain itu SKIP."""
    side = np.where(prob[:, BUY] >= prob[:, SELL], BUY, SELL)
    ps = prob[np.arange(len(prob)), side]
    return np.where((ps >= threshold) & (ps > prob[:, SKIP]), side, SKIP)


CAL_EDGES = (0.0, 0.35, 0.40, 0.45, 0.50, 0.55, 0.60, 0.70, 1.01)


def calibration(prob: np.ndarray, net: np.ndarray, edges=CAL_EDGES) -> list[dict]:
    """Keyakinan sisi terkuat (BUY/SELL) per keputusan vs hasil nyata sisi itu (net > 0)."""
    side = np.where(prob[:, BUY] >= prob[:, SELL], BUY, SELL)
    ps = prob[np.arange(len(prob)), side]
    pnl = net[np.arange(len(prob)), np.where(side == BUY, 0, 1)]
    out = []
    for lo, hi in zip(edges[:-1], edges[1:]):
        m = (ps >= lo) & (ps < hi)
        if m.any():
            out.append(dict(lo=lo, hi=min(hi, 1.0), n=int(m.sum()), confidence=float(ps[m].mean()),
                            win=float((pnl[m] > 0).mean()), pips=float(pnl[m].mean())))
    return out


def _pf(p: np.ndarray):
    loss = -p[p < 0].sum()
    return float(p[p > 0].sum() / loss) if loss > 0 else (None if not len(p) else float("inf"))


def metrics(actions: np.ndarray, net: np.ndarray, gross: np.ndarray) -> dict:
    on = actions != SKIP
    col = np.where(actions == BUY, 0, 1)[on]
    rows = np.flatnonzero(on)
    pnl = net[rows, col]
    curve = np.cumsum(pnl)
    both = net[rows].ravel()  # arah acak: rata-rata kedua sisi pada bar yang sama
    return dict(
        trades=int(on.sum()), buys=int((actions == BUY).sum()), sells=int((actions == SELL).sum()),
        precision=float((pnl > 0).mean()) if len(pnl) else None,
        pf=_pf(pnl), pf_gross=_pf(gross[rows, col]), pips=float(pnl.sum()),
        avg_pips=float(pnl.mean()) if len(pnl) else None,
        max_dd=float((np.maximum.accumulate(np.r_[0, curve]) - np.r_[0, curve]).max()) if len(pnl) else 0.0,
        random_precision=float((both > 0).mean()) if len(both) else None,
        random_pf=_pf(both),
    )


def boosting_features(Xs: np.ndarray, idx: np.ndarray) -> np.ndarray:
    """Pembanding: fitur candle terakhir + lag 1, 2, 4, 8 (diratakan)."""
    return np.concatenate([Xs[idx - lag] for lag in (0, 1, 2, 4, 8)], axis=1)


def _boost(Xs, ds, tr, te, threshold, seed):
    try:
        from sklearn.ensemble import HistGradientBoostingClassifier
    except ImportError:
        return None
    clf = HistGradientBoostingClassifier(max_iter=200, learning_rate=0.05, max_leaf_nodes=15,
                                         l2_regularization=1.0, early_stopping=True,
                                         validation_fraction=0.15, class_weight="balanced", random_state=seed)
    clf.fit(boosting_features(Xs, ds["idx"][tr]), ds["y"][tr])
    prob = np.zeros((len(te), 3))
    prob[:, clf.classes_] = clf.predict_proba(boosting_features(Xs, ds["idx"][te]))
    return policy(prob, threshold)


def run_folds(ds: dict, cfg: Config, backend: str = "numpy", log=print, calibrate: bool = False) -> dict:
    T = cfg.model.seq_len
    n = len(ds["idx"])
    result = {}
    for s, sp in enumerate(splits(n, ds["end"], ds["idx"], cfg.eval.folds, cfg.eval.holdout)):
        tr, te = sp["train"], sp["test"]
        last_train_bar = ds["idx"][tr[-1]]
        scaler = Scaler.fit(ds["X"][: last_train_bar + 1])
        Xs = scaler(ds["X"])
        log(f"[{sp['name']}] latih {len(tr)} sampel, uji {len(te)} sampel")
        from .nn_numpy import predict_proba
        xtr, xte = sequences(Xs, ds["idx"][tr], T), sequences(Xs, ds["idx"][te], T)
        aug = None
        if getattr(cfg.train, "mirror", False):
            xm = sequences(scaler(features.mirror(ds["X"])), ds["idx"][tr], T)
            y = ds["y"][tr]
            aug = (xm, np.where(y == BUY, SELL, np.where(y == SELL, BUY, y)))
        members = [fit(xtr, ds["y"][tr], cfg, backend, log=log, seed_offset=s + 1000 * e, aug=aug)
                   for e in range(max(1, cfg.train.ensemble))]
        model = members[0]
        prob = np.mean([predict_proba(m["params"], xte, cfg.model) for m in members], axis=0)
        act = policy(prob, cfg.eval.threshold)
        row = dict(transformer=metrics(act, ds["net"][te], ds["gross"][te]),
                   train=int(len(tr)), test=int(len(te)), epochs=len(model["history"]), history=model["history"],
                   start=int(ds["t"][te[0]]), end=int(ds["t"][te[-1]]),
                   label_share={c: float((ds["y"][te] == i).mean()) for i, c in enumerate(CLASSES)})
        if calibrate:
            row["calibration"] = calibration(prob, ds["net"][te])
            row["_te"], row["_act"], row["_prob"] = te, act, prob  # hanya untuk percobaan, tidak disimpan
        b = _boost(Xs, ds, tr, te, cfg.eval.threshold, cfg.train.seed + s)
        if b is not None:
            row["boosting"] = metrics(b, ds["net"][te], ds["gross"][te])
        m = row["transformer"]
        log(f"[{sp['name']}] transformer: {m['trades']} trade, PF {fmt(m['pf'])}, presisi {fmt(m['precision'])}, "
            f"acak PF {fmt(m['random_pf'])}" + (f" | boosting PF {fmt(row['boosting']['pf'])}" if b is not None else ""))
        result[sp["name"]] = row
    return result


def fmt(v):
    return "-" if v is None else f"{v:.2f}"


def gate(folds: dict, cfg: Config, model: str = "transformer") -> dict:
    """Sinyal hanya boleh dipakai bila semua syarat terpenuhi (tetap mode shadow)."""
    wf = [v[model] for k, v in folds.items() if k.startswith("wf")]
    ho = folds["holdout"][model]
    wf_trades = sum(m["trades"] for m in wf)
    wins = sum(1 for m in wf if m["pf"] is not None and m["pf"] > 1)
    prec = [m for m in wf if m["precision"] is not None]
    reasons = []
    if wins <= len(wf) / 2:
        reasons.append(f"PF > 1 hanya di {wins}/{len(wf)} lipatan walk-forward")
    if not (ho["pf"] is not None and ho["pf"] > 1):
        reasons.append(f"PF holdout {fmt(ho['pf'])} tidak > 1")
    if wf_trades < cfg.eval.min_wf_trades:
        reasons.append(f"trade walk-forward {wf_trades} < {cfg.eval.min_wf_trades}")
    if ho["trades"] < cfg.eval.min_holdout_trades:
        reasons.append(f"trade holdout {ho['trades']} < {cfg.eval.min_holdout_trades}")
    if ho["precision"] is None or ho["random_precision"] is None or ho["precision"] <= ho["random_precision"]:
        reasons.append("presisi holdout tidak di atas arah acak")
    if prec and sum(m["precision"] > m["random_precision"] for m in prec) <= len(prec) / 2:
        reasons.append("presisi walk-forward tidak di atas arah acak pada mayoritas lipatan")
    return dict(eligible=not reasons, reasons=reasons, wf_pf_wins=wins, wf_trades=wf_trades,
                holdout_pf=ho["pf"], holdout_trades=ho["trades"])
