"""Lokaler Entwicklungs-Server ohne Browser-Cache (nur für die Entwicklung, nicht Teil der App).

Start im Projektordner:  python3 dev-server.py   ->  http://localhost:8123
"""
import functools
import http.server
import pathlib

PORT = 8123
ROOT = pathlib.Path(__file__).resolve().parent


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


if __name__ == "__main__":
    handler = functools.partial(NoCacheHandler, directory=str(ROOT))
    with http.server.ThreadingHTTPServer(("127.0.0.1", PORT), handler) as server:
        print(f"Abi-Planer läuft auf http://localhost:{PORT}")
        server.serve_forever()
