#!/usr/bin/env python3
"""Local preview server for the map: like `python3 -m http.server`, but it tells the browser not to cache,
so a normal reload always shows the latest files (no stale pages while editing).

Usage:  python3 tools/devserver.py [port]      (default 8766; serves the site folder)
"""
import functools, http.server, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


class NoCache(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8766
    server = http.server.ThreadingHTTPServer(("", port), functools.partial(NoCache, directory=ROOT))
    print(f"Serving {ROOT} at http://localhost:{port}/ (no caching)", flush=True)
    server.serve_forever()
