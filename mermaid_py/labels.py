"""Label triple-barrier dari trade simulasi.

Keputusan setelah candle H1 ke-i: entry di open candle i+1, SL = stop_atr x ATR(i),
TP = reward_r x SL, batas waktu `horizon` candle. Bila satu candle menyentuh SL dan
TP sekaligus, SL diproses lebih dulu (konservatif). Gap melewati SL memakai harga
open yang lebih buruk. Keputusan yang jalurnya melewati jeda sesi (candle tidak
berurutan per jam) dibuang, sama seperti Mermaid Section 60.

Label: BUY bila trade BUY berakhir untung bersih, SELL bila trade SELL untung bersih,
selain itu SKIP. Dengan biaya > 0 keduanya tidak mungkin untung bersamaan.
"""
from __future__ import annotations

import numpy as np

from .config import BUY, HOUR, PIP, SELL, SKIP, Costs, LabelConfig


def simulate(b: np.ndarray, i: int, side: int, atr: float, cfg: LabelConfig) -> tuple[float, int, str]:
    """Pip kotor (sebelum biaya), jumlah jam terbuka, dan alasan keluar."""
    entry = b[i + 1, 1]
    risk = cfg.stop_atr * atr
    stop = entry - side * risk
    take = entry + side * cfg.reward_r * risk
    for k in range(1, cfg.horizon + 1):
        _, o, h, l, c = b[i + k]
        if k > 1 and (o - stop) * side <= 0:  # gap melewati SL
            return (o - entry) * side / PIP, k, "gap"
        hit_stop = (l <= stop) if side > 0 else (h >= stop)
        hit_take = (h >= take) if side > 0 else (l <= take)
        if hit_stop:
            return -risk / PIP, k, "stop"
        if hit_take:
            return cfg.reward_r * risk / PIP, k, "take"
    return (b[i + cfg.horizon, 4] - entry) * side / PIP, cfg.horizon, "time"


def outcomes(b: np.ndarray, atr: np.ndarray, valid: np.ndarray, cfg: LabelConfig) -> dict:
    """Hasil BUY dan SELL untuk setiap keputusan layak.

    Mengembalikan idx (indeks candle keputusan), gross [n,2] (kolom 0=BUY, 1=SELL),
    hours [n,2], end (indeks candle terakhir trade, untuk purging)."""
    n = len(b)
    hourly = np.r_[np.diff(b[:, 0]) == HOUR, False]
    run = np.r_[0, np.cumsum(hourly[:-1])]
    idx = []
    for i in np.flatnonzero(valid):
        if i + cfg.horizon < n and run[i + cfg.horizon] - run[i] == cfg.horizon and atr[i] > 0:
            idx.append(i)
    idx = np.array(idx, dtype=int)
    gross = np.zeros((len(idx), 2))
    hours = np.zeros((len(idx), 2), dtype=int)
    reason = np.empty((len(idx), 2), dtype=object)
    for r, i in enumerate(idx):
        for col, side in enumerate((1, -1)):
            gross[r, col], hours[r, col], reason[r, col] = simulate(b, i, side, atr[i], cfg)
    end = idx + hours.max(axis=1) if len(idx) else idx
    return dict(idx=idx, gross=gross, hours=hours, reason=reason, end=end)


def net(out: dict, costs: Costs) -> np.ndarray:
    """Pip bersih [n,2] = kotor - biaya pulang pergi - swap per jam."""
    swap = np.array([costs.swap_long, costs.swap_short])
    return out["gross"] - costs.round_trip - out["hours"] * swap


def label(out: dict, cfg: LabelConfig) -> np.ndarray:
    """Label kelas dengan biaya label tetap (bukan biaya pemilik) agar lineage stabil."""
    fixed = Costs(spread=0, commission=cfg.cost_pips, slippage=0, latency=0)
    p = net(out, fixed)
    return np.where(p[:, 0] > 0, BUY, np.where(p[:, 1] > 0, SELL, SKIP)).astype(int)
