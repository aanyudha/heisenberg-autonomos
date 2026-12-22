"""Fitur jadwal berita ekonomi dari data/news/calendar.json (ditulis aplikasi), read-only.

Yang dipakai hanya JADWAL (diketahui sebelum rilis), bukan angka hasil rilis, jadi tidak
ada look-ahead. Berita sedang dibatasi pada rilis yang jadwalnya lengkap 2022-2026;
ISM dan data zona euro tidak lengkap setelah April 2025 sehingga tidak dijadikan fitur.
"""
from __future__ import annotations

import datetime as dt
import json
from pathlib import Path

import numpy as np

from .config import HOUR, ROOT

FULL_MEDIUM = {"Jobless Claims", "Retail Sales", "GDP"}
NAMES = ("news_to_high", "news_since_high", "news_to_medium", "news_since_medium", "news_ok")
SPAN = 24.0  # jam


def broker_offset(utc_ms: np.ndarray) -> np.ndarray:
    """Jam broker = UTC+2, dan UTC+3 selama musim panas Eropa (sama dengan src/news.ts)."""
    t = np.atleast_1d(np.asarray(utc_ms, dtype=float))
    out = np.full(len(t), 2.0 * HOUR)
    years = np.unique(t.astype("int64").astype("datetime64[ms]").astype("datetime64[Y]").astype(int) + 1970)

    def last_sunday(y: int, month: int) -> float:
        d = dt.datetime(y, month, 31, 1, tzinfo=dt.timezone.utc)
        return (d - dt.timedelta(days=(d.weekday() + 1) % 7)).timestamp() * 1000
    for y in years:
        out[(t >= last_sunday(int(y), 3)) & (t < last_sunday(int(y), 10))] = 3.0 * HOUR
    return out


def broker_to_utc(raw: np.ndarray) -> np.ndarray:
    raw = np.asarray(raw, dtype=float)
    return raw - broker_offset(raw - 2 * HOUR)


def load(path: Path | None = None) -> np.ndarray | None:
    """Larik (n, 2): [waktu UTC ms, 1 bila berita besar]. None bila kalender belum ada."""
    path = path or ROOT / "data" / "news" / "calendar.json"
    if not path.is_file() or path.is_symlink() or path.stat().st_size > 5_000_000:
        return None
    raw = json.loads(path.read_text(encoding="utf-8"))
    if raw.get("version") != 1:
        raise ValueError("NEWS_SCHEMA")
    rows = [(float(e["at"]), 1.0 if e["tier"] == "high" else 0.0) for e in raw["events"]
            if e["tier"] == "high" or e["name"] in FULL_MEDIUM]
    a = np.array(sorted(set(rows)), dtype=float).reshape(-1, 2)
    if not np.isfinite(a).all():
        raise ValueError("NEWS_VALUES")
    return a if len(a) else None


def features(decision: np.ndarray, events: np.ndarray | None) -> np.ndarray:
    """Kedekatan 0..1: 1 = tepat saat rilis, 0 = 24 jam atau lebih."""
    out = np.zeros((len(decision), len(NAMES)))
    if events is None or not len(events):
        return out
    for col, big in ((0, 1.0), (2, 0.0)):
        at = events[events[:, 1] == big, 0]
        if not len(at):
            continue
        j = np.searchsorted(at, decision, side="left")
        ahead = np.where(j < len(at), at[np.minimum(j, len(at) - 1)] - decision, np.inf) / HOUR
        behind = np.where(j > 0, decision - at[np.maximum(j - 1, 0)], np.inf) / HOUR
        out[:, col] = np.maximum(0, 1 - ahead / SPAN)
        out[:, col + 1] = np.maximum(0, 1 - behind / SPAN)
    out[:, 4] = (decision >= events[0, 0]) & (decision <= events[-1, 0])
    return out
