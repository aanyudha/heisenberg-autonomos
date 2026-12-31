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


def save(params, scaler, manifest: dict, folder: str = MODELS, activate: bool = True) -> dict:
    """params: satu set bobot, atau daftar set bobot (ensemble). Anggota pertama memakai
    awalan "p:" seperti sebelumnya, anggota berikutnya "p1:", "p2:", ...
    trained.json selalu menunjuk hasil latihan terbaru; latest.json (model aktif) hanya
    diganti bila activate."""
    members = params if isinstance(params, list) else [params]
    arrays = {}
    for e, m in enumerate(members):
        arrays.update({f"p{e or ''}:{k}": v for k, v in m.items()})
    buf = io.BytesIO()
    np.savez(buf, **arrays, **{"s:mean": scaler.mean, "s:std": scaler.std})
    blob = buf.getvalue()
    sha = hashlib.sha256(blob).hexdigest()
    mid = sha[:12]
    d = models_dir(folder)
    (d / f"{mid}.npz").write_bytes(blob)
    manifest = dict(manifest, id=mid, sha256=sha, created=int(time.time() * 1000))
    (d / f"{mid}.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    (d / "trained.json").write_text(json.dumps({"id": mid}), encoding="utf-8")
    if activate:
        (d / "latest.json").write_text(json.dumps({"id": mid}), encoding="utf-8")
    return manifest


def newest(folder: str = MODELS) -> dict | None:
    """Manifest hasil latihan terbaru, dipasang atau tidak (untuk jadwal latihan ulang)."""
    d = models_dir(folder)
    for name in ("trained.json", "latest.json"):
        f = d / name
        if f.is_file():
            mid = json.loads(f.read_text(encoding="utf-8"))["id"]
            if mid.isalnum() and (d / f"{mid}.json").is_file():
                return json.loads((d / f"{mid}.json").read_text(encoding="utf-8"))
    return None


def active_manifest(folder: str = MODELS) -> dict | None:
    d = models_dir(folder)
    f = d / "latest.json"
    if not f.is_file():
        return None
    mid = json.loads(f.read_text(encoding="utf-8"))["id"]
    m = d / f"{mid}.json"
    return json.loads(m.read_text(encoding="utf-8")) if mid.isalnum() and m.is_file() else None


def load(mid: str | None = None, folder: str = MODELS) -> tuple[dict, np.ndarray, np.ndarray, dict]:
    members, mean, std, manifest = load_members(mid, folder)
    return members[0], mean, std, manifest


def load_members(mid: str | None = None, folder: str = MODELS) -> tuple[list, np.ndarray, np.ndarray, dict]:
    """Semua anggota ensemble (model lama berisi satu anggota)."""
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
    groups: dict[int, dict] = {}
    for k in z.files:
        head, _, name = k.partition(":")
        if head.startswith("p") and (head == "p" or head[1:].isdigit()):
            groups.setdefault(int(head[1:] or 0), {})[name] = z[k]
    members = [groups[e] for e in sorted(groups)]
    if not members:
        raise ValueError("MODEL_EMPTY")
    return members, z["s:mean"], z["s:std"], manifest
