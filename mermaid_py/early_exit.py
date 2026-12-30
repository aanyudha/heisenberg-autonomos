"""Uji historis: keluar lebih awal saat sinyal Mermaid berbalik, dibanding TP/SL saja.

Hanya pengujian di atas keputusan uji (walk-forward/holdout). Tidak ada jalur order.
Setiap trade dimulai di open candle i+1 seperti label. Setelah candle i+k tutup tanpa
menyentuh SL/TP, keputusan Mermaid di candle itu dibaca; bila aturannya terpenuhi,
posisi ditutup di open candle berikutnya dengan biaya pulang pergi dan swap yang sama.
Aturan: "berlawanan" = sinyal sisi lawan; "skip_atau_berlawanan" = apa pun selain sisi sama.
"""
from __future__ import annotations

import numpy as np

from .config import BUY, PIP, SELL, SKIP, LabelConfig

RULES = ("berlawanan", "skip_atau_berlawanan")


def _exit_now(rule: str, side_action: int, a: int | None) -> bool:
    if a is None:
        return False
    if rule == "berlawanan":
        return a != SKIP and a != side_action
    return a != side_action


def simulate(b: np.ndarray, i: int, side: int, atr: float, cfg: LabelConfig, act_at: dict, rule: str):
    """Pip kotor, jam terbuka, alasan keluar (stop/take/gap/time/sinyal)."""
    side_action = BUY if side > 0 else SELL
    entry = b[i + 1, 1]
    risk = cfg.stop_atr * atr
    stop = entry - side * risk
    take = entry + side * cfg.reward_r * risk
    for k in range(1, cfg.horizon + 1):
        _, o, h, l, c = b[i + k]
        if k > 1 and (o - stop) * side <= 0:
            return (o - entry) * side / PIP, k, "gap"
        if ((l <= stop) if side > 0 else (h >= stop)):
            return -risk / PIP, k, "stop"
        if ((h >= take) if side > 0 else (l <= take)):
            return cfg.reward_r * risk / PIP, k, "take"
        if k < cfg.horizon and _exit_now(rule, side_action, act_at.get(i + k)):
            return (b[i + k + 1, 1] - entry) * side / PIP, k, "sinyal"
    return (b[i + cfg.horizon, 4] - entry) * side / PIP, cfg.horizon, "time"


def _pf(p):
    loss = -p[p < 0].sum()
    return float(p[p > 0].sum() / loss) if loss > 0 else None


def compare(b: np.ndarray, ds: dict, te: np.ndarray, actions: np.ndarray, cfg: LabelConfig) -> dict:
    """Bandingkan TP/SL saja dengan tiap aturan keluar awal pada trade yang sama."""
    costs = ds["costs"]
    bars = ds["idx"][te]
    act_at = {int(i): int(a) for i, a in zip(bars, actions)}
    on = np.flatnonzero(actions != SKIP)
    col = np.where(actions[on] == BUY, 0, 1)
    base = ds["net"][te][on, col]
    base_reason = ds["reason"][te][on, col]
    out = dict(trades=int(len(on)), tpsl=dict(pf=_pf(base), pips=float(base.sum()),
                                               precision=float((base > 0).mean()) if len(base) else None))
    swap = np.array([costs.swap_long, costs.swap_short])
    for rule in RULES:
        pnl = np.empty(len(on))
        early = np.zeros(len(on), dtype=bool)
        for n, (r, c) in enumerate(zip(on, col)):
            i = int(bars[r])
            g, hrs, why = simulate(b, i, 1 if c == 0 else -1, float(ds["atr"][i]), cfg, act_at, rule)
            pnl[n] = g - costs.round_trip - hrs * swap[c]
            early[n] = why == "sinyal"
        out[rule] = dict(
            pf=_pf(pnl), pips=float(pnl.sum()), precision=float((pnl > 0).mean()) if len(pnl) else None,
            early_exits=int(early.sum()),
            would_have_hit_tp=int((early & (base_reason == "take")).sum()),
            would_have_hit_sl=int((early & np.isin(base_reason, ("stop", "gap"))).sum()),
            pips_vs_tpsl=float((pnl - base)[early].sum()),
        )
    return out
