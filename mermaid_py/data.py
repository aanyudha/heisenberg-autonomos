"""Sumber data candle dan biaya.

Setiap kerangka waktu berupa larik (n, 5): [waktu buka UTC ms, open, high, low, close]
berbasis bid. Semua pembacaan basis data bersifat read-only (mode=ro) dan tidak
pernah membuka MT5, kredensial, atau jaringan.
"""
from __future__ import annotations

import json
import sqlite3
from pathlib import Path

import numpy as np

from .config import DAY, FRAMES, HOUR, MINUTE, ROOT, Costs

Frames = dict  # str -> np.ndarray (n, 5)


def check_frame(b: np.ndarray, ms: int) -> None:
    if b.ndim != 2 or b.shape[1] != 5 or not len(b) or not np.isfinite(b).all():
        raise ValueError("INVALID_ROWS")
    t, o, h, l, c = b.T
    if np.any(np.diff(t) < ms) or np.any(l <= 0) or np.any(l > np.minimum(o, c)) or np.any(h < np.maximum(o, c)):
        raise ValueError("INVALID_TIME_OR_OHLC")


def aggregate(m5: np.ndarray, ms: int) -> np.ndarray:
    """Gabungkan bar kecil menjadi bar besar; hanya bucket yang sudah selesai."""
    key = m5[:, 0] // ms * ms
    edges = np.flatnonzero(np.r_[True, np.diff(key) != 0, True])
    out = []
    for a, z in zip(edges[:-1], edges[1:]):
        seg = m5[a:z]
        out.append([key[a], seg[0, 1], seg[:, 2].max(), seg[:, 3].min(), seg[-1, 4]])
    out = np.array(out)
    last_close = m5[-1, 0] + (m5[1, 0] - m5[0, 0] if len(m5) > 1 else 5 * MINUTE)
    return out[out[:, 0] + ms <= last_close]


def synthetic(n_h1: int = 3000, seed: int = 60, start_ms: int = 1_704_067_200_000,
              drift: float = 4e-6, ar: float = 0.04) -> Frames:
    """Jalur M5 deterministik (tanpa jaringan) dengan volatilitas per sesi dan akhir pekan tutup.

    drift = besar tren rezim per M5, ar = momentum M5. drift=0, ar=0 menghasilkan
    random walk murni yang TIDAK bisa diprediksi (dipakai tes kebocoran data)."""
    rng = np.random.default_rng(seed)
    step = 5 * MINUTE
    times = []
    t = start_ms
    while len(times) < n_h1 * 12:
        wd = (t // DAY + 3) % 7  # 1970-01-01 = Kamis (3); 0=Senin
        if wd < 5:
            times.append(t)
        t += step
    times = np.array(times, dtype=np.int64)
    hour = (times // HOUR) % 24
    vol = np.where((hour >= 7) & (hour < 17), 1.4, np.where((hour >= 12) & (hour < 21), 1.2, 0.7)) * 0.00018
    regime = np.repeat(rng.normal(0, drift, len(times) // 600 + 1), 600)[: len(times)]
    eps = rng.standard_t(5, len(times)) * vol / np.sqrt(5 / 3)
    r = np.zeros(len(times))
    for i in range(1, len(times)):
        r[i] = ar * r[i - 1] + regime[i] + eps[i]
    close = 1.10 * np.exp(np.cumsum(r))
    open_ = np.r_[1.10, close[:-1]]
    wig = np.abs(rng.normal(0, 1, (2, len(times)))) * vol * close * 0.6
    high = np.maximum(open_, close) + wig[0]
    low = np.minimum(open_, close) - wig[1]
    m5 = np.column_stack([times, open_, high, low, close])
    frames = {"M5": m5}
    for name in ("M15", "M30", "H1", "H4", "D1"):
        frames[name] = aggregate(m5, FRAMES[name])
    return frames


def load_import(path: Path) -> Frames:
    """Format impor Mermaid: {symbol, frames: {H1: [[t,o,h,l,c], ...], ...}}."""
    path = Path(path)
    if path.stat().st_size > 12 * 1024 * 1024:
        raise ValueError("IMPORT_TOO_LARGE")
    d = json.loads(path.read_text(encoding="utf-8-sig"))
    if not str(d.get("symbol", "")).startswith("EURUSD") or "H1" not in d.get("frames", {}):
        raise ValueError("IMPORT_SCHEMA")
    out = {}
    for name, rows in d["frames"].items():
        if name in FRAMES:
            b = np.asarray(rows, dtype=float)
            check_frame(b, FRAMES[name])
            out[name] = b
    return out


def _ro(path: Path) -> sqlite3.Connection:
    if not path.is_file() or path.is_symlink():
        raise FileNotFoundError(str(path))
    return sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True, timeout=5)


def load_history(path: Path | None = None, limits: dict | None = None) -> Frames:
    """Histori EURUSD milik aplikasi (data/mermaid/history.db), read-only.

    Waktu mentah broker dinormalisasi sekali ke UTC: utc = raw - offsetMs."""
    path = Path(path or ROOT / "data" / "mermaid" / "history.db")
    # H1 tidak dibatasi 4900 seperti Mermaid bawaan: data latih ikut bertambah tiap minggu.
    limits = limits or dict(D1=1500, H4=5000, H1=20000, M30=8000, M15=16000, M5=59000)
    con = _ro(path)
    try:
        con.execute("BEGIN")
        offset = 0
        if con.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='projection'").fetchone():
            row = con.execute("SELECT offsetMs FROM projection WHERE id=1").fetchone()
            offset = int(row[0]) if row else 0
        out = {}
        for name, cap in limits.items():
            rows = con.execute("SELECT raw,o,h,l,c FROM bars WHERE tf=? ORDER BY raw DESC LIMIT ?", (name, cap)).fetchall()
            if rows:
                b = np.asarray(rows[::-1], dtype=float)
                b[:, 0] -= offset
                out[name] = b
    finally:
        con.close()
    if "H1" not in out:
        raise ValueError("NO_H1_HISTORY")
    return out


def load_costs(path: Path | None = None) -> Costs:
    """Biaya terbaru dari Pengaturan -> Biaya (tabel cost_config di data/forex.db), read-only.

    Bila tidak ada, dipakai kontrak default Section 60."""
    path = Path(path or ROOT / "data" / "forex.db")
    try:
        con = _ro(path)
    except FileNotFoundError:
        return Costs()
    try:
        row = con.execute("SELECT version, body FROM cost_config ORDER BY at DESC LIMIT 1").fetchone()
    except sqlite3.Error:
        row = None
    finally:
        con.close()
    if not row:
        return Costs()
    body = json.loads(row[1])
    base = Costs()
    def num(k, default):
        v = body.get(k)
        return float(v) if isinstance(v, (int, float)) and -100 <= v <= 100 else default
    return Costs(spread=num("spread", base.spread), commission=num("commission", base.commission),
                 slippage=num("slippage", base.slippage), latency=num("latency", base.latency),
                 swap_long=num("swapLong", 0.0), swap_short=num("swapShort", 0.0),
                 source=f"cost_config v{row[0]}")


def load(source: str, path: str | None = None) -> Frames:
    if source == "synthetic":
        return synthetic()
    if source == "history":
        return load_history(Path(path) if path else None)
    if source == "import":
        return load_import(Path(path) if path else ROOT / "data" / "imports" / "mermaid.json")
    raise ValueError("UNKNOWN_SOURCE")
