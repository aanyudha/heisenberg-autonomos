"""Percobaan pembanding: model biasa vs dropout vs ensemble, dengan ujian yang sama.

Hanya membaca histori (read-only) dan menulis laporan ke data/mermaid_py/experiments.
Tidak menyimpan model, tidak mengubah latest.json, tidak punya jalur order.
"""
from __future__ import annotations

import json
import time
from dataclasses import replace

import numpy as np

from . import data, early_exit, evaluate
from .config import BUY, HOUR, SELL, Config, data_dir

VARIANTS = {
    "biasa": dict(dropout=0.0, ensemble=1),
    "dropout-0.1": dict(dropout=0.1, ensemble=1),
    "dropout-0.2": dict(dropout=0.2, ensemble=1),
    "ensemble-5": dict(dropout=0.0, ensemble=5),
    "dropout-0.1+ensemble-5": dict(dropout=0.1, ensemble=5),
    "cermin": dict(dropout=0.0, ensemble=1, mirror=True),
    "cermin+ensemble-5": dict(dropout=0.0, ensemble=5, mirror=True),
}


def trend_signals(path=None) -> dict:
    """Sinyal strategi A dari backtest (data/backtests/signals.json): jam keputusan -> (sisi, ada ruang TP)."""
    from .config import ROOT
    p = path or ROOT / "data" / "backtests" / "signals.json"
    try:
        rows = json.loads(open(p, encoding="utf-8").read())["signals"]
    except (OSError, ValueError, KeyError):
        return {}
    return {int(r["at"]) // HOUR * HOUR: (int(r["side"]), bool(r["room"])) for r in rows}


def sides(ds: dict, te, act, trend: dict) -> dict:
    """Hasil BUY dan SELL terpisah, dan kecocokan dengan strategi tren (perkiraan order sumber B)."""
    net = ds["net"][te]
    out = {}
    for name, a, col in (("buy", BUY, 0), ("sell", SELL, 1)):
        p = net[act == a, col]
        loss = -p[p < 0].sum()
        out[name] = dict(n=int(len(p)), pips=float(p.sum()), win=float((p > 0).mean()) if len(p) else None,
                         pf=float(p[p > 0].sum() / loss) if loss > 0 else None)
    dec = (ds["t"][te] + HOUR).astype(np.int64)
    sig = [trend.get(int(d)) for d in dec]
    has = np.array([s is not None for s in sig])
    tside = np.array([0 if s is None else s[0] for s in sig])
    room = np.array([bool(s and s[1]) for s in sig])
    mside = np.where(act == BUY, 1, np.where(act == SELL, -1, 0))
    agree = has & (mside == tside) & (mside != 0)
    weeks = max(1e-9, (dec[-1] - dec[0]) / (7 * 24 * HOUR)) if len(dec) else 1e-9
    out["trend"] = dict(signals=int(has.sum()), agree=int(agree.sum()), agree_room=int((agree & room).sum()),
                        oppose=int((has & (mside == -tside) & (mside != 0)).sum()), weeks=round(float(weeks), 1),
                        covered=bool(has.any()))
    return out


FILTER_LEVELS = (0.35, 0.40, 0.45)


def _stats(p: np.ndarray) -> dict:
    loss = -p[p < 0].sum()
    return dict(n=int(len(p)), pips=float(p.sum()), win=float((p > 0).mean()) if len(p) else None,
                pf=float(p[p > 0].sum() / loss) if loss > 0 else None)


def trend_filter(ds: dict, te, prob: np.ndarray, trend: dict) -> dict:
    """Mermaid sebagai penyaring: hanya candle bersinyal tren, ambil bila peluang sisi tren cukup.

    Hasil memakai label yang sama (SL 1,5 ATR, TP 2R, 6 candle, biaya spread) pada sisi tren,
    jadi 'semua' dan 'disaring' dibandingkan pada candle, biaya dan periode yang sama."""
    net = ds["net"][te]
    dec = (ds["t"][te] + HOUR).astype(np.int64)
    sig = [trend.get(int(d)) for d in dec]
    rows = np.array([i for i, s in enumerate(sig) if s is not None], dtype=int)
    if not len(rows):
        return dict(signals=0)
    tside = np.array([sig[i][0] for i in rows])
    room = np.array([sig[i][1] for i in rows])
    pnl = net[rows, np.where(tside > 0, 0, 1)]
    p_side = prob[rows, np.where(tside > 0, BUY, SELL)]
    p_opp = prob[rows, np.where(tside > 0, SELL, BUY)]
    out = dict(signals=int(len(rows)))
    for scope, m in (("all", np.ones(len(rows), bool)), ("room", room)):
        d = dict(take_all=_stats(pnl[m]), side_over_opposite=_stats(pnl[m & (p_side > p_opp)]))
        for lv in FILTER_LEVELS:
            d[f"p>={lv:.2f}"] = _stats(pnl[m & (p_side >= lv)])
        out[scope] = d
    return out


def variant(cfg: Config, dropout: float, ensemble: int, mirror: bool = False) -> Config:
    return replace(cfg, model=replace(cfg.model, dropout=dropout),
                   train=replace(cfg.train, ensemble=ensemble, mirror=mirror))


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
        sides={k: folds[k]["sides"] for k in sorted(folds) if "sides" in folds[k]},
        trend_filter={k: folds[k]["trend_filter"] for k in sorted(folds) if "trend_filter" in folds[k]},
    )


def run(source: str = "history", path: str | None = None, names=None, backend: str = "torch",
        frames: dict | None = None, cfg: Config | None = None, log=print, seed: int | None = None) -> dict:
    cfg = cfg or Config()
    if cfg.model.arch == "stack":  # percobaan varian tetap pada satu otak transformer
        cfg = replace(cfg, model=replace(cfg.model, arch="transformer"))
    if seed is not None:
        cfg = replace(cfg, train=replace(cfg.train, seed=seed))
    frames = frames if frames is not None else data.load(source, path)
    costs = data.load_costs() if source != "synthetic" else data.Costs()
    ds = evaluate.dataset(frames, cfg, costs)
    out_dir = data_dir() / "experiments"
    out_dir.mkdir(parents=True, exist_ok=True)
    stamp = time.strftime("%Y%m%d-%H%M%S")
    trend = trend_signals() if source != "synthetic" else {}
    report = dict(source=source, started=stamp, seed=cfg.train.seed, decisions=int(len(ds["idx"])), variants={})
    for name in names or list(VARIANTS):
        v = VARIANTS[name]
        log(f"=== {name}: dropout {v['dropout']}, ensemble {v['ensemble']} ===")
        t0 = time.time()
        c = variant(cfg, **v)
        folds = evaluate.run_folds(ds, c, backend, log, calibrate=True)
        for k, f in folds.items():
            te, act, prob = f.pop("_te"), f.pop("_act"), f.pop("_prob")
            f["trend_filter"] = trend_filter(ds, te, prob, trend)
            f["early_exit"] = early_exit.compare(frames["H1"], ds, te, act, c.label)
            f["sides"] = sides(ds, te, act, trend)
        s = summary(folds, evaluate.gate(folds, c))
        s.update(dict(v, mirror=v.get("mirror", False)), minutes=round((time.time() - t0) / 60, 1))
        report["variants"][name] = s
        log(f"=== {name}: WF PF>1 {s['wf_pf_wins']}/4, holdout PF {evaluate.fmt(s['holdout_pf'])}, "
            f"layak {'YA' if s['eligible'] else 'TIDAK'}, {s['minutes']} menit ===")
        (out_dir / f"{stamp}.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    return report
