"""Local test server: serves dist/vatsim-gates/html_ui at / and tools/test.html at /test.html."""
import http.server, os, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
UI = os.path.join(ROOT, "dist", sys.argv[2] if len(sys.argv) > 2 else "vatsim-gates", "html_ui")
TEST = os.path.join(ROOT, "tools", "test.html")


class H(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=UI, **k)

    def translate_path(self, path):
        if path.split("?")[0] == "/test.html":
            return TEST
        return super().translate_path(path)


port = int(sys.argv[1]) if len(sys.argv) > 1 else 8811
http.server.ThreadingHTTPServer(("127.0.0.1", port), H).serve_forever()
