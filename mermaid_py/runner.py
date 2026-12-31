"""Siklus belajar Large Language Mermaid yang berjalan di dalam `serve`.

Setiap menit:
1. Prediksi shadow untuk setiap candle H1 baru yang sudah tutup (dicatat ke predictions.json).
   Hanya candle SETELAH batas data latih model yang dicatat, supaya penilaian jujur.
2. Nilai prediksi lama begitu 6 candle trade-nya selesai (triple-barrier, biaya model).
3. Latihan ulang otomatis bila model berumur >= retrain_hours DAN ada >= min_new_bars H1 baru.

Status terkini ditulis ke status.json agar dasbor tahu Mermaid sedang apa.
Tidak ada jalur order, akun, MT5 atau kredensial.
"""
from __future__ import annotations

import json
import os
import re
import threading
import time
import traceback
from pathlib import Path

import numpy as np

from . import data, features, labels, meta, pipeline, store
from .config import CLASSES, HOUR, Config, Costs, LabelConfig, data_dir

STAGES = ["wf1", "wf2", "wf3", "wf4", "holdout", "final", "manage"]
MAX_PREDICTIONS = 5000
BACKFILL = 48


def _write(path: Path, obj) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(obj, indent=1), encoding="utf-8")
    os.replace(tmp, path)


def _read(path: Path, default):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return default


def status_path() -> Path:
    return data_dir() / "status.json"


def predictions_path() -> Path:
    return data_dir() / "predictions.json"


class Runner:
    def __init__(self, source: str, path: str | None = None, retrain_hours: float = 24.0,
                 min_new_bars: int = 24, backend: str = "numpy", interval: float = 60.0, auto_train: bool = True,
                 status_file: str = "status.json"):
        self.status_file = status_file
        self.source, self.path = source, path
        self.retrain_hours, self.min_new_bars = retrain_hours, min_new_bars
        self.backend, self.interval, self.auto_train = backend, interval, auto_train
        self._stop = threading.Event()
        self._lock = threading.Lock()
        self.status = dict(state="starting", detail="", progress=None, started=None,
                           lastTraining=None, lastError=None, retrainHours=retrain_hours,
                           minNewBars=min_new_bars, autoTrain=auto_train, backend=backend)

    # ---------- status ----------
    def set(self, **kw):
        with self._lock:
            self.status.update(kw)
            self.status["heartbeat"] = int(time.time() * 1000)
            _write(data_dir() / self.status_file, self.status)

    # ---------- prediksi ----------
    def predict_new(self, frames: dict, manifest: dict) -> int:
        preds = _read(predictions_path(), [])
        known = {p["decisionTime"] for p in preds if p.get("model") == manifest["id"]}
        h1 = frames["H1"]
        now = int(time.time() * 1000)
        trained_until = int(manifest["data"]["last"]) + HOUR
        decisions = [int(t) + HOUR for t in h1[:, 0] if int(t) + HOUR <= now and int(t) + HOUR > trained_until]
        todo = [d for d in decisions[-BACKFILL:] if d not in known]
        for d in todo:
            self.set(state="predicting", detail=f"prediksi candle {time.strftime('%Y-%m-%d %H:%M', time.gmtime(d / 1000))} UTC")
            s = pipeline.signal(frames, manifest["id"], now_ms=d)
            if s["decisionTime"] != d:
                continue
            preds.append(dict(model=manifest["id"], decisionTime=d, loggedAt=now, probabilities=s["probabilities"],
                              action=s["action"], eligible=s["eligible"], actionable=s["actionable"], outcome=None))
        if todo:
            _write(predictions_path(), preds[-MAX_PREDICTIONS:])
        return len(todo)

    def resolve(self, frames: dict) -> int:
        preds = _read(predictions_path(), [])
        open_ = [p for p in preds if p.get("outcome") is None]
        if not open_:
            return 0
        h1 = frames["H1"]
        _, atr, _ = features.h1_features(frames)
        pos = {int(t) + HOUR: i for i, t in enumerate(h1[:, 0])}
        manifests, done = {}, 0
        for p in open_:
            i = pos.get(p["decisionTime"])
            if i is None:
                continue
            if p["model"] not in manifests:
                try:
                    manifests[p["model"]] = store.load(p["model"])[3]
                except (OSError, ValueError):
                    manifests[p["model"]] = None
            m = manifests[p["model"]]
            if m is None:
                continue
            cfg = LabelConfig(**m["config"]["label"])
            if i + cfg.horizon >= len(h1):
                continue  # trade belum selesai
            if not np.all(np.diff(h1[i: i + cfg.horizon + 1, 0]) == HOUR):
                p["outcome"] = dict(status="path_gap")
                done += 1
                continue
            out = {"gross": np.zeros((1, 2)), "hours": np.zeros((1, 2), dtype=int)}
            reasons = []
            for col, side in enumerate((1, -1)):
                g, hrs, why = labels.simulate(h1, i, side, atr[i], cfg)
                out["gross"][0, col], out["hours"][0, col] = g, hrs
                reasons.append(why)
            c = m.get("costs") or {}
            costs = Costs(**{k: c[k] for k in ("spread", "commission", "slippage", "latency", "swap_long", "swap_short") if k in c})
            net = labels.net(out, costs)[0]
            truth = CLASSES[int(labels.label(out, cfg)[0])]
            pnl = None
            if p["action"] == "BUY":
                pnl = float(net[0])
            elif p["action"] == "SELL":
                pnl = float(net[1])
            p["outcome"] = dict(status="done", label=truth, correct=p["action"] == truth, pips=pnl,
                                buyPips=float(net[0]), sellPips=float(net[1]), exit=reasons,
                                resolvedAt=int(time.time() * 1000))
            done += 1
        if done:
            _write(predictions_path(), preds)
        return done

    # ---------- latihan ulang ----------
    def due(self, frames: dict, manifest: dict | None) -> tuple[bool, str]:
        if manifest is None:
            return True, "belum ada model"
        age_h = (time.time() * 1000 - manifest["created"]) / HOUR
        new_bars = int((frames["H1"][:, 0] > manifest["data"]["last"]).sum())
        self.set(nextTraining=int(manifest["created"] + self.retrain_hours * HOUR), newBars=new_bars)
        if age_h < self.retrain_hours:
            return False, f"model berumur {age_h:.1f} jam"
        if new_bars < self.min_new_bars:
            return False, f"baru {new_bars}/{self.min_new_bars} candle H1 baru"
        return True, f"{new_bars} candle H1 baru"

    def train(self, frames: dict, why: str) -> None:
        started = int(time.time() * 1000)
        stage = {"i": 0}
        epochs = Config().train.epochs

        def log(line: str):
            m = re.match(r"\[(\w+)\]", line)
            if m and m.group(1) in STAGES:
                stage["i"] = STAGES.index(m.group(1))
            e = re.match(r"\s+epoch\s+(\d+)", line)
            frac = (stage["i"] + (int(e.group(1)) / epochs if e else 0)) / len(STAGES)
            self.set(state="training", detail=f"{STAGES[stage['i']]}: {line.strip()}", progress=round(min(frac, 0.99), 3))

        if self.backend == "torch":
            import torch  # sisakan separuh CPU untuk aplikasi dan MT5
            torch.set_num_threads(max(1, (os.cpu_count() or 2) // 2))
        self.set(state="training", detail=f"mulai latihan ulang ({why})", progress=0.0, started=started)
        m = pipeline.train(self.source, self.path, backend=self.backend, frames=frames, log=log)
        self.set(lastTraining=dict(model=m["id"], started=started, finished=int(time.time() * 1000),
                                   eligible=m["gate"]["eligible"], reason=why,
                                   activated=m.get("activated", True), active=m.get("kept") or m["id"],
                                   manage=m.get("manage")),
                 progress=None)

    # ---------- pelajaran dari backtest strategi A ----------
    def learn_signals(self, frames: dict, force: bool = False) -> bool:
        """Latih model meta bila backtest membawa sinyal baru; nilai model lama lebih dulu."""
        s = meta.read_signals()
        if s is None or len(s["at"]) < meta.MIN_SIGNALS:
            return False
        try:
            old = store.load(folder=meta.FOLDER)[3]
        except FileNotFoundError:
            old = None
        if old:
            if old["data"]["fingerprint"] == s["fingerprint"] and not force:
                return False
            path = data_dir() / "meta-predictions.json"
            seen = _read(path, [])
            known = {(p["model"], p["at"]) for p in seen}
            new = [p for p in meta.judge(frames, s) if (p["model"], p["at"]) not in known]
            if new:
                _write(path, (seen + new)[-MAX_PREDICTIONS:])
            if time.time() * 1000 - old["created"] < self.retrain_hours * HOUR and not force:
                return False
        self.set(state="training", detail="belajar dari sinyal backtest strategi A", progress=None,
                 started=int(time.time() * 1000))
        meta.train(frames, s, backend=self.backend, log=lambda line: self.set(detail=line))
        return True

    def once(self) -> int:
        """Satu putaran latihan yang dimulai dari web, dalam proses sendiri."""
        try:
            frames = data.load(self.source, self.path)
            self.train(frames, "dimulai dari web")
            self.learn_signals(frames, force=True)
            self.set(state="done", detail="latihan selesai", progress=1.0)
            return 0
        except Exception as e:  # noqa: BLE001 - alasan harus terlihat di web
            self.set(state="error", detail=str(e)[:300], progress=None)
            return 1

    # ---------- siklus ----------
    def step(self) -> None:
        frames = data.load(self.source, self.path)
        try:
            manifest = store.load()[3]
        except FileNotFoundError:
            manifest = None
        if manifest:
            self.predict_new(frames, manifest)
        self.resolve(frames)
        if self.auto_train:
            go, why = self.due(frames, store.newest() or manifest)
            if go:
                self.train(frames, why)
                frames = data.load(self.source, self.path)
                self.predict_new(frames, store.load()[3])
            else:
                self.set(waitReason=why)
            try:
                self.learn_signals(frames)
                self.set(metaError=None)
            except Exception as e:  # noqa: BLE001 - model utama tetap jalan
                self.set(metaError=str(e)[:200])
        self.set(state="idle", detail="menunggu candle H1 berikutnya", progress=None)

    def loop(self) -> None:
        while not self._stop.is_set():
            try:
                self.step()
                self.set(lastError=None)
            except Exception as e:  # noqa: BLE001 - runner tidak boleh mati diam-diam
                self.set(state="error", detail=str(e)[:300], lastError=dict(at=int(time.time() * 1000),
                         message=traceback.format_exc(limit=3)[-600:]), progress=None)
            self._stop.wait(self.interval)

    def start(self) -> threading.Thread:
        t = threading.Thread(target=self.loop, name="llm-runner", daemon=True)
        t.start()
        return t

    def stop(self) -> None:
        self._stop.set()
        self.set(state="stopped", detail="serve dihentikan", progress=None)
