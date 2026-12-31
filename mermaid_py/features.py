"""Vektor input x_t per candle H1.

Baris i hanya memakai data yang sudah tersedia saat candle H1 ke-i tutup
(waktu keputusan T = waktu buka + 1 jam). D1 dan M5 diambil dari bar terakhir
yang sudah tutup pada atau sebelum T. Tidak ada look-ahead.
"""
from __future__ import annotations

import numpy as np

from . import news
from .config import DAY, HOUR, MINUTE

WARMUP = 60

NAMES = (
    "ret1", "ret6", "body", "upper_wick", "lower_wick", "range", "atr_rel", "rsi",
    "ema20_dist", "ema50_dist",
    "hour_sin", "hour_cos", "asia", "london", "newyork",
    "d1_trend", "d1_ret5", "d1_ok",
    "m5_vol", "m5_mom", "m5_ok",
) + news.NAMES


# Cermin harga (naik <-> turun): fitur berarah berganti tanda, sumbu atas/bawah bertukar.
FLIP = ("ret1", "ret6", "body", "rsi", "ema20_dist", "ema50_dist", "d1_trend", "d1_ret5", "m5_mom")
SWAP = (("upper_wick", "lower_wick"),)


def mirror(X: np.ndarray) -> np.ndarray:
    """Salinan X seolah grafik dibalik vertikal. Fitur waktu, volatilitas dan berita tetap."""
    M = X.copy()
    for n in FLIP:
        M[:, NAMES.index(n)] *= -1
    for a, b in SWAP:
        i, j = NAMES.index(a), NAMES.index(b)
        M[:, [i, j]] = X[:, [j, i]]
    return M


def indicators(b: np.ndarray) -> np.ndarray:
    """EMA20, EMA50, RSI14 (Wilder) dan ATR14 (rata-rata true range), hanya dari awalan."""
    n = len(b)
    out = np.zeros((n, 4))
    fast = slow = b[0, 4]
    prev = b[0, 1]
    pos = neg = 0.0
    tr = np.zeros(n)
    for i in range(n):
        _, o, h, l, c = b[i]
        fast += 2 / 21 * (c - fast)
        slow += 2 / 51 * (c - slow)
        k = max(1, min(14, i))
        pos += (max(c - prev, 0) - pos) / k
        neg += (max(prev - c, 0) - neg) / k
        rsi = 100 * pos / (pos + neg) if pos + neg else 50.0
        tr[i] = max(h, prev) - min(l, prev)
        atr = tr[max(0, i - 13): i + 1].mean()
        out[i] = fast, slow, rsi, atr
        prev = c
    return out


def h1_features(frames: dict) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Kembalikan (X [n, F], atr [n], valid [n]) sejajar dengan frames['H1']."""
    b = frames["H1"]
    n = len(b)
    t, o, h, l, c = b.T
    ema20, ema50, rsi, atr = indicators(b).T
    a = np.maximum(atr, 1e-10)
    X = np.zeros((n, len(NAMES)))
    prev = np.r_[c[0], c[:-1]]
    lag6 = c[np.maximum(0, np.arange(n) - 6)]
    X[:, 0] = np.log(c / prev) / (a / c)
    X[:, 1] = np.log(c / lag6) / (a / c)
    X[:, 2] = (c - o) / a
    X[:, 3] = (h - np.maximum(o, c)) / a
    X[:, 4] = (np.minimum(o, c) - l) / a
    X[:, 5] = (h - l) / a
    X[:, 6] = a / c * 1e4  # ATR dalam pip
    X[:, 7] = (rsi - 50) / 50
    X[:, 8] = (c - ema20) / a
    X[:, 9] = (c - ema50) / a

    decision = t + HOUR
    hour = (decision // HOUR) % 24
    X[:, 10] = np.sin(2 * np.pi * hour / 24)
    X[:, 11] = np.cos(2 * np.pi * hour / 24)
    X[:, 12] = (hour < 8)
    X[:, 13] = (hour >= 7) & (hour < 16)
    X[:, 14] = (hour >= 12) & (hour < 21)

    d1 = frames.get("D1")
    if d1 is not None and len(d1) > 20:
        dind = indicators(d1)
        close_t = d1[:, 0] + DAY
        j = np.searchsorted(close_t, decision, side="right") - 1
        ok = (j >= 20) & (decision - close_t[np.maximum(j, 0)] <= 4 * DAY)
        jj = np.maximum(j, 0)
        datr = np.maximum(dind[jj, 3], 1e-10)
        X[:, 15] = np.where(ok, (d1[jj, 4] - dind[jj, 0]) / datr, 0)
        X[:, 16] = np.where(ok, (d1[jj, 4] - d1[np.maximum(jj - 5, 0), 4]) / datr, 0)
        X[:, 17] = ok

    m5 = frames.get("M5")
    if m5 is not None and len(m5) > 12:
        close_t = m5[:, 0] + 5 * MINUTE
        hi = np.searchsorted(close_t, decision, side="right")
        lo = np.searchsorted(close_t, decision - HOUR, side="right")
        for i in np.flatnonzero(hi - lo >= 6):
            seg = m5[lo[i]: hi[i], 4]
            rets = np.diff(np.log(seg))
            X[i, 18] = rets.std() * np.sqrt(12) / (a[i] / c[i]) if len(rets) > 1 else 0
            X[i, 19] = (seg[-1] - seg[max(0, len(seg) - 4)]) / a[i]
            X[i, 20] = 1
    elif (m15 := frames.get("M15")) is not None and len(m15) > 4:
        # Histori M5 hanya setahun lebih; M15 tersedia sejak 2022, jadi artinya sama di semua tahun.
        close_t = m15[:, 0] + 15 * MINUTE
        hi = np.searchsorted(close_t, decision, side="right")
        lo = np.searchsorted(close_t, decision - HOUR, side="right")
        for i in np.flatnonzero(hi - lo >= 3):
            seg = m15[lo[i]: hi[i]]
            X[i, 18] = np.log(seg[:, 4] / seg[:, 1]).std() * 2 / (a[i] / c[i])
            X[i, 19] = (seg[-1, 4] - seg[-1, 1]) / a[i]
            X[i, 20] = 1

    X[:, 21:] = news.features(decision, frames.get("news"))

    valid = np.arange(n) >= WARMUP
    return X, atr, valid
