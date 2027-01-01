"""Latihan: cross-entropy + backpropagation + AdamW, dengan early stopping kronologis."""
from __future__ import annotations

import time

import numpy as np

from . import nn_numpy as nn
from . import nn_torch
from .config import Config


class Scaler:
    """Standardisasi z-score yang dihitung HANYA dari baris latihan."""

    def __init__(self, mean: np.ndarray, std: np.ndarray):
        self.mean, self.std = mean.astype(np.float32), std.astype(np.float32)

    @staticmethod
    def fit(X: np.ndarray) -> "Scaler":
        return Scaler(X.mean(0), np.where(X.std(0) > 1e-8, X.std(0), 1.0))

    def __call__(self, X: np.ndarray) -> np.ndarray:
        return np.clip((X - self.mean) / self.std, -6, 6).astype(np.float32)


def sequences(Xs: np.ndarray, idx: np.ndarray, T: int) -> np.ndarray:
    """Jendela 64 candle yang berakhir di candle keputusan: (n, T, F)."""
    if not len(idx):
        return np.zeros((0, T, Xs.shape[1]), np.float32)
    w = np.lib.stride_tricks.sliding_window_view(Xs, T, axis=0)  # (n-T+1, F, T)
    return np.ascontiguousarray(w[idx - T + 1].transpose(0, 2, 1))


def class_weights(y: np.ndarray, k: int, cap: float) -> np.ndarray:
    n = np.bincount(y, minlength=k).astype(float)
    w = np.where(n > 0, len(y) / (k * np.maximum(n, 1)), 0.0)
    return np.clip(w, 0, cap).astype(np.float32)


def fit(x: np.ndarray, y: np.ndarray, cfg: Config, backend: str = "numpy", log=None, seed_offset: int = 0,
        aug: tuple | None = None) -> dict:
    """Latih satu model. Validasi = ekor kronologis data latihan (bukan data uji).

    aug = (x2, y2) sejajar dengan x: hanya baris bagian latihan yang ditambahkan; validasi tetap data asli."""
    tc, mc = cfg.train, cfg.model
    seed = tc.seed + seed_offset
    rng = np.random.default_rng(seed)
    nval = max(1, int(len(x) * tc.val_frac))
    xt, yt, xv, yv = x[:-nval], y[:-nval], x[-nval:], y[-nval:]
    if aug is not None:
        xt, yt = np.concatenate([xt, aug[0][:-nval]]), np.concatenate([yt, aug[1][:-nval]])
    w = class_weights(yt, mc.n_classes, tc.max_class_weight)
    params = nn.init_params(mc, x.shape[2], seed=seed)
    if mc.dropout > 0 and backend != "torch":
        raise RuntimeError("DROPOUT_NEEDS_TORCH")
    if getattr(mc, "arch", "transformer") != "transformer" and backend != "torch":
        raise RuntimeError("ARCH_NEEDS_TORCH")
    if backend == "torch":
        if not nn_torch.available():
            raise RuntimeError("TORCH_NOT_INSTALLED")
        trainer = nn_torch.Trainer(params, mc, tc.lr, tc.weight_decay, w, seed)
    else:
        opt = nn.AdamW(params, tc.lr, tc.weight_decay)
    best, best_loss, bad, history = None, np.inf, 0, []
    t0 = time.time()
    for epoch in range(tc.epochs):
        order = rng.permutation(len(xt))
        losses = []
        for s in range(0, len(order), tc.batch):
            b = order[s:s + tc.batch]
            if backend == "torch":
                losses.append(trainer.step(xt[b], yt[b]))
            else:
                logits, cache = nn.forward(params, xt[b], mc)        # 1. forward
                loss, dlogits, _ = nn.cross_entropy(logits, yt[b], w)  # 2. loss
                grads = nn.backward(params, cache, dlogits, mc)       # 3. backpropagation
                opt.step(params, grads)                               # 4. geser bobot sedikit
                losses.append(loss)
        current = trainer.params() if backend == "torch" else params
        pv = nn.predict_proba(current, xv, mc)
        vloss = float(-np.log(np.clip(pv[np.arange(len(yv)), yv], 1e-12, None)).mean())
        history.append(dict(epoch=epoch + 1, train_loss=float(np.mean(losses)), val_loss=vloss))
        if log:
            log(f"  epoch {epoch + 1:2d}  train_loss {np.mean(losses):.4f}  val_loss {vloss:.4f}")
        if vloss < best_loss - 1e-4:
            best_loss, bad = vloss, 0
            best = {k: v.copy() for k, v in current.items()}
        else:
            bad += 1
            if bad >= tc.patience:
                break
    return dict(params=best, history=history, best_val_loss=best_loss, class_weights=w.tolist(),
                seconds=round(time.time() - t0, 1), backend=backend)
