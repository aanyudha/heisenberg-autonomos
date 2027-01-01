"""Arsitektur yang sama di PyTorch; gradien dari `loss.backward()`.

Bobot memakai nama yang sama dengan `nn_numpy`, jadi model hasil latihan PyTorch
disimpan sebagai .npz biasa dan bisa dijalankan tanpa PyTorch (API shadow hanya
butuh NumPy). PyTorch bersifat opsional: `available()` False bila belum terpasang.
"""
from __future__ import annotations

import numpy as np

from .config import ModelConfig

try:  # opsional
    import torch
    import torch.nn.functional as F
except ImportError:  # pragma: no cover - tergantung lingkungan
    torch = None


def available() -> bool:
    return torch is not None


def _ln(x, g, b):
    return F.layer_norm(x, (x.shape[-1],), g, b, eps=1e-5)


def gru_forward(p: dict, x, cfg: ModelConfig, train: bool = False):
    """Rumus sama dengan nn_numpy.gru_forward; dropout pada input dan memori akhir saat latihan."""
    B, T, _ = x.shape
    rate = getattr(cfg, "dropout", 0.0) if train else 0.0
    if rate > 0:
        x = F.dropout(x, rate, True)
    # Kernel GRU bawaan PyTorch (urutan gerbang r, z, n; rumus sama, sekitar 2x lebih cepat
    # daripada perulangan Python). Gradien tetap mengalir ke bobot bernama di p.
    H = cfg.gru_hidden
    w_ih = torch.cat([p["gru.Wr"], p["gru.Wz"], p["gru.Wn"]], 1).T
    w_hh = torch.cat([p["gru.Ur"], p["gru.Uz"], p["gru.Un"]], 1).T
    b_ih = torch.cat([p["gru.br"], p["gru.bz"], p["gru.bn"]])
    b_hh = torch.cat([x.new_zeros(2 * H), p["gru.bun"]])
    _, h = torch._VF.gru(x, x.new_zeros((1, B, H)), [w_ih, w_hh, b_ih, b_hh], True, 1, 0.0, False, False, True)
    h = h[0]
    if rate > 0:
        h = F.dropout(h, rate, True)
    return _ln(h, p["lnf_g"], p["lnf_b"]) @ p["Wout"] + p["bout"]


def forward(p: dict, x, cfg: ModelConfig, train: bool = False):
    if getattr(cfg, "arch", "transformer") == "gru":
        return gru_forward(p, x, cfg, train)
    B, T, _ = x.shape
    hn = cfg.n_heads
    dk = cfg.d_model // hn
    rate = getattr(cfg, "dropout", 0.0) if train else 0.0
    drop = (lambda t: F.dropout(t, rate, True)) if rate > 0 else (lambda t: t)
    h = drop(x @ p["We"] + p["be"] + p["pos"][-T:])
    for l in range(cfg.n_layers):
        a = _ln(h, p[f"{l}.ln1_g"], p[f"{l}.ln1_b"])
        q = (a @ p[f"{l}.Wq"] + p[f"{l}.bq"]).view(B, T, hn, dk).transpose(1, 2)
        k = (a @ p[f"{l}.Wk"] + p[f"{l}.bk"]).view(B, T, hn, dk).transpose(1, 2)
        v = (a @ p[f"{l}.Wv"] + p[f"{l}.bv"]).view(B, T, hn, dk).transpose(1, 2)
        A = torch.softmax(q @ k.transpose(-1, -2) / dk ** 0.5, dim=-1)
        o = (A @ v).transpose(1, 2).reshape(B, T, cfg.d_model)
        h = h + drop(o @ p[f"{l}.Wo"] + p[f"{l}.bo"])
        f = _ln(h, p[f"{l}.ln2_g"], p[f"{l}.ln2_b"])
        h = h + drop(torch.relu(f @ p[f"{l}.W1"] + p[f"{l}.b1"]) @ p[f"{l}.W2"] + p[f"{l}.b2"])
    h = _ln(h, p["lnf_g"], p["lnf_b"])
    return h[:, -1, :] @ p["Wout"] + p["bout"]


def to_torch(p: dict, dtype=None) -> dict:
    dtype = dtype or torch.float32
    return {k: torch.tensor(np.asarray(v), dtype=dtype, requires_grad=True) for k, v in p.items()}


def to_numpy(tp: dict) -> dict:
    return {k: v.detach().cpu().numpy().astype(np.float32) for k, v in tp.items()}


def grads(p: dict, x: np.ndarray, y: np.ndarray, cfg: ModelConfig, weights=None, dtype=None):
    """Loss dan gradien semua bobot lewat autograd (dipakai tes paritas)."""
    tp = to_torch(p, dtype or torch.float64)
    xt = torch.tensor(x, dtype=tp["We"].dtype)
    w = None if weights is None else torch.tensor(weights, dtype=tp["We"].dtype)
    loss = F.cross_entropy(forward(tp, xt, cfg), torch.tensor(y), weight=w)
    loss.backward()  # <- backpropagation otomatis
    return float(loss), {k: v.grad.numpy() for k, v in tp.items()}


class Trainer:
    """Latihan PyTorch dengan AdamW; dipanggil oleh train.fit(backend='torch')."""

    def __init__(self, p: dict, cfg: ModelConfig, lr: float, weight_decay: float, class_weights: np.ndarray, seed: int):
        torch.manual_seed(seed)
        self.cfg = cfg
        self.tp = to_torch(p)
        decay = [v for k, v in self.tp.items() if v.ndim == 2 and k != "pos"]
        rest = [v for k, v in self.tp.items() if not (v.ndim == 2 and k != "pos")]
        self.opt = torch.optim.AdamW([{"params": decay, "weight_decay": weight_decay},
                                      {"params": rest, "weight_decay": 0.0}], lr=lr)
        self.w = torch.tensor(class_weights, dtype=torch.float32)

    def step(self, x: np.ndarray, y: np.ndarray) -> float:
        self.opt.zero_grad()
        loss = F.cross_entropy(forward(self.tp, torch.from_numpy(x), self.cfg, train=True),
                               torch.from_numpy(y), weight=self.w)
        loss.backward()
        torch.nn.utils.clip_grad_norm_(list(self.tp.values()), 1.0)
        self.opt.step()
        return loss.item()

    def params(self) -> dict:
        return to_numpy(self.tp)
