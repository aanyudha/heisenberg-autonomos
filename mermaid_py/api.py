"""API lokal read-only untuk mode shadow.

Hanya mendengar di 127.0.0.1 / ::1 / localhost. Hanya GET. Tidak ada jalur order,
akun, MT5 atau kredensial; setiap jawaban membawa authority "none".

    GET /health   status server dan model
    GET /signal   probabilitas BUY/SELL/SKIP untuk candle H1 terakhir yang sudah tutup
    GET /model    ringkasan manifest (gate, lipatan, biaya)
    GET /manage   saran Mermaid untuk posisi terbuka: tahan, rapatkan SL atau tutup
                  (?side=1|-1&entry=&stop=&take=&risk=&opened=<ms>&style=safe|big)
    GET /explain  aktivasi neuron model aktif untuk animasi (tanpa wewenang, tidak dipakai keputusan)
    GET /manager  ringkasan pengelola posisi (gaya, syarat lolos, hasil uji)
"""
from __future__ import annotations

import json
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import socket

from urllib.parse import parse_qs, urlsplit

from . import data, explain, manage, pipeline, store

LOOPBACK = {"127.0.0.1", "::1", "localhost"}


class Service:
    def __init__(self, source: str, path: str | None = None, cache_seconds: float = 30.0):
        self.source, self.path, self.cache_seconds = source, path, cache_seconds
        self._lock = threading.Lock()
        self._cached = (0.0, None)

    def signal(self) -> dict:
        with self._lock:
            at, value = self._cached
            if value is not None and time.time() - at < self.cache_seconds:
                return value
            value = pipeline.signal(data.load(self.source, self.path))
            self._cached = (time.time(), value)
            return value

    def explain(self) -> dict:
        """Aktivasi model aktif untuk animasi; terpisah dari sinyal dan tidak dipakai untuk keputusan."""
        with self._lock:
            at, value = getattr(self, "_explained", (0.0, None))
            if value is not None and time.time() - at < self.cache_seconds:
                return value
            value = explain.trace(data.load(self.source, self.path))
            self._explained = (time.time(), value)
            return value

    def manage(self, q: dict) -> dict:
        def num(k):
            v = float(q[k][0])
            if v != v or v in (float("inf"), float("-inf")):
                raise ValueError("BAD_POSITION")
            return v
        frames = data.load(self.source, self.path)
        sig = self.signal()
        prob = [sig["probabilities"][c] for c in ("SKIP", "BUY", "SELL")]
        return manage.decide(frames, prob, int(num("side")), num("entry"), num("stop"), num("take"),
                             num("risk"), int(num("opened")), q["style"][0])

    def manager(self) -> dict:
        m = manage.active_manifest()
        if m is None:
            raise FileNotFoundError("NO_MANAGER")
        keep = ("id", "created", "entry_model", "states", "rules", "costs", "gate", "periods", "activated")
        return dict({k: m.get(k) for k in keep}, authority="none")

    def model(self) -> dict:
        _, _, _, m = store.load()
        keep = ("id", "kind", "source", "backend", "parameters", "data", "costs", "gate", "boosting_gate", "folds", "final", "created")
        return {k: m.get(k) for k in keep}


def handler(service: Service):
    class H(BaseHTTPRequestHandler):
        server_version = "MermaidPy/1"

        def _send(self, code: int, body: dict):
            raw = json.dumps(body).encode()
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def do_GET(self):
            try:
                if self.path == "/health":
                    try:
                        m = store.load()[3]
                        model = dict(id=m["id"], eligible=m["gate"]["eligible"])
                    except FileNotFoundError:
                        model = None
                    return self._send(200, dict(ok=True, mode="shadow", authority="none", source=service.source, model=model))
                if self.path == "/signal":
                    return self._send(200, service.signal())
                if self.path == "/explain":
                    return self._send(200, service.explain())
                if self.path == "/model":
                    return self._send(200, service.model())
                u = urlsplit(self.path)
                if u.path == "/manage":
                    try:
                        return self._send(200, service.manage(parse_qs(u.query)))
                    except (KeyError, IndexError, TypeError):
                        return self._send(422, dict(error="BAD_POSITION", authority="none"))
                if u.path == "/manager":
                    return self._send(200, service.manager())
                return self._send(404, dict(error="NOT_FOUND"))
            except FileNotFoundError:
                return self._send(503, dict(error="NO_MODEL", mode="shadow", authority="none"))
            except ValueError as e:
                return self._send(422, dict(error=str(e), mode="shadow", authority="none"))

        def _deny(self):
            self._send(405, dict(error="READ_ONLY"))

        do_POST = do_PUT = do_DELETE = do_PATCH = _deny

        def log_message(self, *args):  # jangan menulis log permintaan ke konsol
            pass

    return H


class _Exclusive(ThreadingHTTPServer):
    """Satu serve per port. Di Windows SO_REUSEADDR membiarkan dua proses mengikat
    port yang sama, sehingga dua runner bisa melatih dan menulis model bersamaan."""
    allow_reuse_address = False

    def server_bind(self):
        if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


def make_server(service: Service, host: str = "127.0.0.1", port: int = 8765) -> ThreadingHTTPServer:
    if host not in LOOPBACK:
        raise ValueError("LOOPBACK_ONLY")
    return _Exclusive((host, port), handler(service))
