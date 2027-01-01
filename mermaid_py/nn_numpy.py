"""Transformer kecil dengan backpropagation manual di NumPy.

Ini implementasi "buka kap mesin" dari gambar Mermaid:

    1. Input       x_t                             (B, T, F)
    2. Embedding   h_t = W_e x_t + b_e + posisi_t   (B, T, d)
    3. N x layer   h = h + Attention(LN(h))         softmax(Q K^T / sqrt(d_k)) V
                   h = h + FFN(LN(h))               ReLU(h W_1 + b_1) W_2 + b_2
    4. Output      p = softmax(W_o LN(h_T) + b_o)    SKIP / BUY / SELL
    5. Loss        L = -1/N sum log p(y_i | x_<=t)   cross-entropy

`backward()` menghitung dL/dW untuk SETIAP bobot dengan aturan rantai, mundur
dari loss ke input. Itulah backpropagation. Versi PyTorch (`nn_torch.py`) memakai
nama bobot yang sama dan mendapat gradien yang sama lewat `loss.backward()`;
tes `test_backprop.py` membuktikan keduanya cocok dengan turunan numerik.
"""
from __future__ import annotations

import numpy as np

from .config import ModelConfig

EPS = 1e-5


def init_params(cfg: ModelConfig, n_features: int, seed: int = 60, dtype=np.float32) -> dict:
    if getattr(cfg, "arch", "transformer") == "gru":
        return gru_init(cfg, n_features, seed, dtype)
    rng = np.random.default_rng(seed)
    d, f = cfg.d_model, cfg.d_ff

    def w(fan_in, *shape, scale=1.0):
        return (rng.standard_normal(shape) * scale / np.sqrt(fan_in)).astype(dtype)

    resid = 1 / np.sqrt(2 * cfg.n_layers)  # residual kecil agar 4 layer stabil
    p = {"We": w(n_features, n_features, d), "be": np.zeros(d, dtype),
         "pos": (rng.standard_normal((cfg.seq_len, d)) * 0.02).astype(dtype)}
    for l in range(cfg.n_layers):
        p.update({
            f"{l}.ln1_g": np.ones(d, dtype), f"{l}.ln1_b": np.zeros(d, dtype),
            f"{l}.Wq": w(d, d, d), f"{l}.bq": np.zeros(d, dtype),
            f"{l}.Wk": w(d, d, d), f"{l}.bk": np.zeros(d, dtype),
            f"{l}.Wv": w(d, d, d), f"{l}.bv": np.zeros(d, dtype),
            f"{l}.Wo": w(d, d, d, scale=resid), f"{l}.bo": np.zeros(d, dtype),
            f"{l}.ln2_g": np.ones(d, dtype), f"{l}.ln2_b": np.zeros(d, dtype),
            f"{l}.W1": w(d, d, f), f"{l}.b1": np.zeros(f, dtype),
            f"{l}.W2": w(f, f, d, scale=resid), f"{l}.b2": np.zeros(d, dtype),
        })
    p.update({"lnf_g": np.ones(d, dtype), "lnf_b": np.zeros(d, dtype),
              "Wout": w(d, d, cfg.n_classes, scale=0.1), "bout": np.zeros(cfg.n_classes, dtype)})
    return p


def count(p: dict) -> int:
    return int(sum(v.size for v in p.values()))


# ---------- blok dasar: forward menyimpan cache, backward memakai cache ----------

def ln_fwd(x, g, b):
    mu = x.mean(-1, keepdims=True)
    inv = 1 / np.sqrt(x.var(-1, keepdims=True) + EPS)
    xh = (x - mu) * inv
    return xh * g + b, (xh, inv, g)


def ln_bwd(dy, cache):
    xh, inv, g = cache
    n = xh.shape[-1]
    dxh = dy * g
    dx = inv / n * (n * dxh - dxh.sum(-1, keepdims=True) - xh * (dxh * xh).sum(-1, keepdims=True))
    return dx, (dy * xh).reshape(-1, n).sum(0), dy.reshape(-1, n).sum(0)


def lin_grads(x, dy):
    """dW = x^T dy dan db = sum dy, dijumlahkan atas batch dan waktu."""
    return x.reshape(-1, x.shape[-1]).T @ dy.reshape(-1, dy.shape[-1]), dy.reshape(-1, dy.shape[-1]).sum(0)


def heads(x, h):
    B, T, d = x.shape
    return x.reshape(B, T, h, d // h).transpose(0, 2, 1, 3)


def merge(x):
    B, H, T, k = x.shape
    return x.transpose(0, 2, 1, 3).reshape(B, T, H * k)


def softmax(z, axis=-1):
    z = z - z.max(axis, keepdims=True)
    e = np.exp(z)
    return e / e.sum(axis, keepdims=True)


# ---------- model ----------

def forward(p: dict, x: np.ndarray, cfg: ModelConfig):
    """Kembalikan logits (B, 3) dan cache untuk backward."""
    if getattr(cfg, "arch", "transformer") == "gru":
        return gru_forward(p, x, cfg), None
    T = x.shape[1]
    cache = {"x": x}
    h = x @ p["We"] + p["be"] + p["pos"][-T:]
    scale = 1 / np.sqrt(cfg.d_model // cfg.n_heads)
    layers = []
    for l in range(cfg.n_layers):
        c = {}
        a_in, c["ln1"] = ln_fwd(h, p[f"{l}.ln1_g"], p[f"{l}.ln1_b"])
        q = heads(a_in @ p[f"{l}.Wq"] + p[f"{l}.bq"], cfg.n_heads)
        k = heads(a_in @ p[f"{l}.Wk"] + p[f"{l}.bk"], cfg.n_heads)
        v = heads(a_in @ p[f"{l}.Wv"] + p[f"{l}.bv"], cfg.n_heads)
        A = softmax(q @ k.transpose(0, 1, 3, 2) * scale)       # softmax(QK^T/sqrt(d))
        o = merge(A @ v)                                       # ... V
        h = h + o @ p[f"{l}.Wo"] + p[f"{l}.bo"]                # residual
        f_in, c["ln2"] = ln_fwd(h, p[f"{l}.ln2_g"], p[f"{l}.ln2_b"])
        z1 = f_in @ p[f"{l}.W1"] + p[f"{l}.b1"]
        r = np.maximum(z1, 0)                                  # ReLU = "garis bengkok"
        h = h + r @ p[f"{l}.W2"] + p[f"{l}.b2"]                # residual
        c.update(a_in=a_in, q=q, k=k, v=v, A=A, o=o, f_in=f_in, z1=z1, r=r)
        layers.append(c)
    hf, cache["lnf"] = ln_fwd(h, p["lnf_g"], p["lnf_b"])
    last = hf[:, -1, :]                                        # h_T: candle terakhir
    logits = last @ p["Wout"] + p["bout"]
    cache.update(layers=layers, last=last, T=T, scale=scale)
    return logits, cache


def cross_entropy(logits, y, weights=None):
    """L = sum w_i * -log p(y_i) / sum w_i dan dL/dlogits = w_i (p - onehot) / sum w_i."""
    p = softmax(logits)
    n = len(y)
    w = np.ones(n) if weights is None else weights[y]
    nll = -np.log(np.clip(p[np.arange(n), y], 1e-12, None))
    loss = float((w * nll).sum() / w.sum())
    d = p.copy()
    d[np.arange(n), y] -= 1
    d *= (w / w.sum())[:, None]
    return loss, d.astype(logits.dtype), p


def backward(p: dict, cache: dict, dlogits: np.ndarray, cfg: ModelConfig) -> dict:
    """Backpropagation: aturan rantai dari dL/dlogits mundur ke setiap bobot."""
    g = {}
    last = cache["last"]
    g["Wout"], g["bout"] = last.T @ dlogits, dlogits.sum(0)
    B, T = dlogits.shape[0], cache["T"]
    dhf = np.zeros((B, T, cfg.d_model), dlogits.dtype)
    dhf[:, -1, :] = dlogits @ p["Wout"].T
    dh, g["lnf_g"], g["lnf_b"] = ln_bwd(dhf, cache["lnf"])
    scale = cache["scale"]
    for l in reversed(range(cfg.n_layers)):
        c = cache["layers"][l]
        # feed-forward: h_out = h_mid + ReLU(LN(h_mid) W1 + b1) W2 + b2
        g[f"{l}.W2"], g[f"{l}.b2"] = lin_grads(c["r"], dh)
        dz1 = (dh @ p[f"{l}.W2"].T) * (c["z1"] > 0)
        g[f"{l}.W1"], g[f"{l}.b1"] = lin_grads(c["f_in"], dz1)
        dx, g[f"{l}.ln2_g"], g[f"{l}.ln2_b"] = ln_bwd(dz1 @ p[f"{l}.W1"].T, c["ln2"])
        dh = dh + dx
        # attention: h_mid = h_in + softmax(QK^T/sqrt(d)) V Wo + bo
        g[f"{l}.Wo"], g[f"{l}.bo"] = lin_grads(c["o"], dh)
        do = heads(dh @ p[f"{l}.Wo"].T, cfg.n_heads)
        A = c["A"]
        dA = do @ c["v"].transpose(0, 1, 3, 2)
        dv = A.transpose(0, 1, 3, 2) @ do
        ds = A * (dA - (dA * A).sum(-1, keepdims=True)) * scale   # turunan softmax
        dq = merge(ds @ c["k"])
        dk = merge(ds.transpose(0, 1, 3, 2) @ c["q"])
        dv = merge(dv)
        da = 0
        for name, dpart in (("q", dq), ("k", dk), ("v", dv)):
            g[f"{l}.W{name}"], g[f"{l}.b{name}"] = lin_grads(c["a_in"], dpart)
            da = da + dpart @ p[f"{l}.W{name}"].T
        dx, g[f"{l}.ln1_g"], g[f"{l}.ln1_b"] = ln_bwd(da, c["ln1"])
        dh = dh + dx
    g["We"], g["be"] = lin_grads(cache["x"], dh)
    gpos = np.zeros_like(p["pos"])
    gpos[-T:] = dh.sum(0)
    g["pos"] = gpos
    return g


def predict_proba(p: dict, x: np.ndarray, cfg: ModelConfig, batch: int = 256) -> np.ndarray:
    out = [softmax(forward(p, x[i:i + batch], cfg)[0]) for i in range(0, len(x), batch)]
    return np.concatenate(out) if out else np.zeros((0, cfg.n_classes))


class AdamW:
    """Pembaruan bobot: W <- W - lr * m_hat / (sqrt(v_hat) + eps) - lr * wd * W."""

    def __init__(self, params: dict, lr=1e-3, weight_decay=1e-4, b1=0.9, b2=0.999):
        self.lr, self.wd, self.b1, self.b2, self.t = lr, weight_decay, b1, b2, 0
        self.m = {k: np.zeros_like(v) for k, v in params.items()}
        self.v = {k: np.zeros_like(v) for k, v in params.items()}

    def step(self, params: dict, grads: dict, clip: float = 1.0):
        self.t += 1
        norm = np.sqrt(sum(float((g.astype(np.float64) ** 2).sum()) for g in grads.values()))
        f = min(1.0, clip / (norm + 1e-12))
        for k, w in params.items():
            gk = grads[k] * f
            self.m[k] = self.b1 * self.m[k] + (1 - self.b1) * gk
            self.v[k] = self.b2 * self.v[k] + (1 - self.b2) * gk * gk
            mh = self.m[k] / (1 - self.b1 ** self.t)
            vh = self.v[k] / (1 - self.b2 ** self.t)
            if w.ndim == 2 and k != "pos":
                w -= self.lr * self.wd * w
            w -= (self.lr * mh / (np.sqrt(vh) + 1e-8)).astype(w.dtype)
        return norm


# ---------- otak kedua: GRU (recurrent), inferensi NumPy; latihan lewat PyTorch ----------
#   z_t = sigmoid(x_t Wz + h_{t-1} Uz + bz)          gerbang "perbarui": seberapa banyak memori diganti
#   r_t = sigmoid(x_t Wr + h_{t-1} Ur + br)          gerbang "lupakan": seberapa banyak memori lama dipakai
#   n_t = tanh(x_t Wn + bn + r_t * (h_{t-1} Un + bun))  usulan memori baru
#   h_t = (1 - z_t) * n_t + z_t * h_{t-1}            memori dibawa ke candle berikutnya
#   p   = softmax(LN(h_T) Wout + bout)

def gru_init(cfg: ModelConfig, n_features: int, seed: int = 60, dtype=np.float32) -> dict:
    rng = np.random.default_rng(seed)
    H = cfg.gru_hidden

    def w(fan_in, *shape, scale=1.0):
        return (rng.standard_normal(shape) * scale / np.sqrt(fan_in)).astype(dtype)
    p = {}
    for g in ("z", "r", "n"):
        p[f"gru.W{g}"] = w(n_features, n_features, H)
        q, _ = np.linalg.qr(rng.standard_normal((H, H)))  # rekuren ortogonal: stabil 64 langkah
        p[f"gru.U{g}"] = q.astype(dtype)
        p[f"gru.b{g}"] = np.zeros(H, dtype)
    p["gru.bun"] = np.zeros(H, dtype)
    p.update({"lnf_g": np.ones(H, dtype), "lnf_b": np.zeros(H, dtype),
              "Wout": w(H, H, cfg.n_classes, scale=0.1), "bout": np.zeros(cfg.n_classes, dtype)})
    return p


def _sig(v):
    return 1 / (1 + np.exp(-v))


def gru_forward(p: dict, x: np.ndarray, cfg: ModelConfig) -> np.ndarray:
    B, T, _ = x.shape
    xz, xr, xn = (x @ p[f"gru.W{g}"] + p[f"gru.b{g}"] for g in ("z", "r", "n"))
    h = np.zeros((B, cfg.gru_hidden), x.dtype)
    for t in range(T):
        z = _sig(xz[:, t] + h @ p["gru.Uz"])
        r = _sig(xr[:, t] + h @ p["gru.Ur"])
        n = np.tanh(xn[:, t] + r * (h @ p["gru.Un"] + p["gru.bun"]))
        h = (1 - z) * n + z * h
    hf, _ = ln_fwd(h, p["lnf_g"], p["lnf_b"])
    return hf @ p["Wout"] + p["bout"]
