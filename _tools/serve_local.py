# -*- coding: utf-8 -*-
"""本地起服（注入 src/_headers 中 /* 段的生产 CSP 与安全头，便于真实浏览器验收）。"""
import functools
import http.server
import os
import socket
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent / "src"
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8277


def parse_global_headers(headers_path: Path) -> list[tuple[str, str]]:
    out = []
    if not headers_path.exists():
        return out
    in_global = False
    for raw in headers_path.read_text(encoding="utf-8").splitlines():
        line = raw.rstrip()
        if not line or line.lstrip().startswith("#"):
            continue
        if not line.startswith((" ", "\t")):
            in_global = (line.strip() == "/*")
            continue
        if in_global and ":" in line:
            k, v = line.split(":", 1)
            out.append((k.strip(), v.strip()))
    return out


GLOBAL_HEADERS = parse_global_headers(ROOT / "_headers")

http.server.SimpleHTTPRequestHandler.extensions_map = dict(
    getattr(http.server.SimpleHTTPRequestHandler, "extensions_map", {}) or {}
)
http.server.SimpleHTTPRequestHandler.extensions_map.update({
    ".webp": "image/webp",
    ".woff2": "font/woff2",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".svg": "image/svg+xml",
    ".webmanifest": "application/manifest+json",
})


class Handler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        for k, v in GLOBAL_HEADERS:
            # Skip HSTS on localhost HTTP
            if k.lower() == "strict-transport-security":
                continue
            self.send_header(k, v)
        super().end_headers()


if __name__ == "__main__":
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    s.settimeout(0.4)
    busy = s.connect_ex(("127.0.0.1", PORT)) == 0
    s.close()
    if busy:
        print(f"port {PORT} is busy")
        raise SystemExit(2)

    http.server.ThreadingHTTPServer.allow_reuse_address = False
    http.server.ThreadingHTTPServer.daemon_threads = True
    handler = functools.partial(Handler, directory=os.path.abspath(str(ROOT)))
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", PORT), handler)
    print(f"serving {ROOT} at http://127.0.0.1:{PORT}/ (with {len(GLOBAL_HEADERS)} CSP/security headers)")
    srv.serve_forever()
