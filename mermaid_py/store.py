"""Penyimpanan model: bobot .npz (tanpa pickle) + manifest JSON dengan SHA-256."""
from __future__ import annotations

import hashlib
import io
import json
import time
from pathlib import Path

import numpy as np

from .config import data_dir


# Model dengan fitur berita (26 fitur) disimpan terpisah, supaya `serve` versi lama yang
# masih berjalan tidak memuat model yang belum dikenalnya.
MODELS = "models-v2"
LEGACY = {"models-v2": "models", "meta-v2": "meta"}


def models_dir(folder: str = MODELS) -> Path:
    d = data_dir() / folder
    d.mkdir(parents=True, exist_ok=True)
    return d


def save(params: dict, scaler, manifest: dict, folder: str = MODELS) -> dict:
    buf = io.BytesIO()
    np.savez(buf, **{f"p:{k}": v for k, v in params.items()}, **{"s:mean": scaler.mean, "s:std": scaler.std})
    blob = buf.getvalue()
    sha = hashlib.sha256(blob).hexdigest()
    mid = sha[:12]
    d = models_dir(folder)
    (d / f"{mid}.npz").write_bytes(blob)
    manifest = dict(manifest, id=mid, sha256=sha, created=int(time.time() * 1000))
    (d / f"{mid}.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    (d / "latest.json").write_text(json.dumps({"id": mid}), encoding="utf-8")
    return manifest


def load(mid: str | None = None, folder: str = MODELS) -> tuple[dict, np.ndarray, np.ndarray, dict]:
    d = models_dir(folder)
    if mid is None:
        latest = d / "latest.json"
        if not latest.is_file():
            raise FileNotFoundError("NO_MODEL")
        mid = json.loads(latest.read_text(encoding="utf-8"))["id"]
    if not mid.isalnum():
        raise ValueError("MODEL_ID")
    if not (d / f"{mid}.json").is_file() and folder in LEGACY:
        d = models_dir(LEGACY[folder])
    manifest = json.loads((d / f"{mid}.json").read_text(encoding="utf-8"))
    blob = (d / f"{mid}.npz").read_bytes()
    if hashlib.sha256(blob).hexdigest() != manifest["sha256"]:
        raise ValueError("MODEL_INTEGRITY")
    z = np.load(io.BytesIO(blob), allow_pickle=False)
    params = {k[2:]: z[k] for k in z.files if k.startswith("p:")}
    return params, z["s:mean"], z["s:std"], manifest
