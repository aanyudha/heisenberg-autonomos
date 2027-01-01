"""Konfigurasi Mermaid Python.

Semua angka bawaan sengaja sama dengan konvensi Mermaid Section 60 agar hasil
bisa dibandingkan: SL 1,5 x ATR, TP 2R, batas 6 candle H1, biaya label tetap
1,5 pip (spread 0,5 + komisi 0,7 + slippage 0,1 + latency 0,2).
"""
from __future__ import annotations

import os
from dataclasses import asdict, dataclass, field
from pathlib import Path

PIP = 1e-4
MINUTE = 60_000
HOUR = 3_600_000
DAY = 86_400_000
FRAMES = {"M5": 5 * MINUTE, "M15": 15 * MINUTE, "M30": 30 * MINUTE, "H1": HOUR, "H4": 4 * HOUR, "D1": DAY}

# Urutan kelas keluaran softmax. Indeks dipakai di seluruh paket.
CLASSES = ("SKIP", "BUY", "SELL")
SKIP, BUY, SELL = 0, 1, 2

ROOT = Path(__file__).resolve().parent.parent


def data_dir() -> Path:
    """Folder privat (diabaikan Git). Tes memakai MERMAID_PY_DATA ke folder sementara."""
    return Path(os.environ.get("MERMAID_PY_DATA", ROOT / "data" / "mermaid_py"))


@dataclass(frozen=True)
class ModelConfig:
    seq_len: int = 64      # 64 candle H1 terakhir
    d_model: int = 48      # lebar vektor h_t
    n_heads: int = 4       # kepala attention
    d_ff: int = 96         # lebar feed-forward (neuron "garis bengkok")
    n_layers: int = 4      # 4 layer transformer
    n_classes: int = 3     # SKIP / BUY / SELL
    dropout: float = 0.0   # hanya saat latihan (PyTorch); 0 = mati, sama dengan model lama
    # Otak GRU (dipasang 1 Jan 2027): membaca 64 candle satu per satu dan membawa memori ke
    # candle berikutnya. Di data beku lolos syarat di 3 dari 3 titik awal, Transformer hanya
    # 1 dari 3, jadi GRU menjadi bawaan latihan. 1 Jan 2027 (keputusan pemilik): bawaan menjadi
    # "stack" = penjaga + Transformer x5 + GRU x5 + hakim, lihat stack.py. Manifest lama tanpa "arch" tetap dibaca
    # sebagai transformer (lihat from_dict). GRU butuh PyTorch untuk latihan; tanpa PyTorch
    # pipeline kembali ke transformer.
    arch: str = "stack"
    gru_hidden: int = 64


@dataclass(frozen=True)
class LabelConfig:
    stop_atr: float = 1.5   # SL = 1,5 x ATR(14) H1
    reward_r: float = 2.0   # TP = 2 x jarak SL
    horizon: int = 6        # batas waktu 6 candle H1
    cost_pips: float = 1.5  # biaya label tetap (kontrak default Section 60)


@dataclass(frozen=True)
class TrainConfig:
    epochs: int = 25
    batch: int = 64
    lr: float = 1e-3
    weight_decay: float = 1e-4
    patience: int = 5
    val_frac: float = 0.15
    seed: int = 60
    max_class_weight: float = 3.0
    # Dipasang 31 Des 2026 atas permintaan pemilik: data latih diberi salinan cermin
    # (naik <-> turun, BUY <-> SELL) dan 5 model dengan seed berbeda dirata-rata peluangnya.
    # Validasi, walk-forward dan holdout tetap memakai data asli.
    mirror: bool = True
    ensemble: int = 5
    # "always": hasil latihan terbaru selalu menjadi model aktif (keputusan pemilik 1 Jan 2027,
    # demo). "gate": hanya bila lolos syarat atau model aktif juga tidak lolos.
    promote: str = "always"


@dataclass(frozen=True)
class EvalConfig:
    folds: int = 4
    holdout: float = 0.2
    threshold: float = 0.45       # tetap, tidak dituning pada data uji
    min_wf_trades: int = 100
    min_holdout_trades: int = 30


@dataclass(frozen=True)
class Costs:
    """Biaya evaluasi dalam pip pulang pergi, swap dalam pip per jam (debit bertanda)."""
    spread: float = 0.5
    commission: float = 0.7
    slippage: float = 0.1
    latency: float = 0.2
    swap_long: float = 0.0
    swap_short: float = 0.0
    source: str = "default-section60"

    @property
    def round_trip(self) -> float:
        return self.spread + self.commission + self.slippage + self.latency


@dataclass(frozen=True)
class Config:
    model: ModelConfig = field(default_factory=ModelConfig)
    label: LabelConfig = field(default_factory=LabelConfig)
    train: TrainConfig = field(default_factory=TrainConfig)
    eval: EvalConfig = field(default_factory=EvalConfig)

    def to_dict(self) -> dict:
        return asdict(self)

    @staticmethod
    def from_dict(d: dict) -> "Config":
        model = {"arch": "transformer", **d["model"]}  # manifest lama: selalu transformer
        return Config(ModelConfig(**model), LabelConfig(**d["label"]),
                      TrainConfig(**d["train"]), EvalConfig(**d["eval"]))
