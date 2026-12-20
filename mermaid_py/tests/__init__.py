"""Tes sintetis offline. Koneksi jaringan selain loopback diblokir untuk seluruh tes."""
import socket

_connect = socket.socket.connect


def _guard(self, address):
    host = address[0] if isinstance(address, tuple) else address
    if host not in ("127.0.0.1", "::1", "localhost"):
        raise OSError(f"NETWORK_BLOCKED_IN_TESTS: {host}")
    return _connect(self, address)


socket.socket.connect = _guard
