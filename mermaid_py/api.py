"""API lokal read-only untuk mode shadow.

Hanya mendengar di 127.0.0.1 / ::1 / localhost. Hanya GET. Tidak ada jalur order,
akun, MT5 atau kredensial; setiap jawaban membawa authority "none".

    GET /health   status server dan model
    GET /signal   probabilitas BUY/SELL/SKIP untuk candle H1 terakhir yang sudah tutup
    GET /model    ringkasan manifest (gate, lipatan, biaya)
"""
from __future__ import annotations

import json
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import socket

from . import data, pipeline, store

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
                if self.path == "/model":
                    return self._send(200, service.model())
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
