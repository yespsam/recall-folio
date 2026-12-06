"""Serve the local app at a stable origin so its browser archive persists."""
import argparse
import functools
import sys
import threading
import webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


class AppHandler(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map,
                      ".mjs": "text/javascript", ".js": "text/javascript"}

    def list_directory(self, path):
        self.send_error(404)
        return None


def main():
    parser = argparse.ArgumentParser(description="在本机打开留声札")
    parser.add_argument("--open", action="store_true", help="启动后打开浏览器")
    parser.add_argument("--port", type=int, default=8731)
    args = parser.parse_args()
    handler = functools.partial(AppHandler, directory=str(Path(__file__).resolve().parent / "app"))
    try:
        server = ThreadingHTTPServer(("127.0.0.1", args.port), handler)
    except OSError as error:
        sys.exit(f"无法启动，端口 {args.port} 可能已被占用。{error}")
    url = f"http://127.0.0.1:{server.server_port}/"
    print(f"留声札已启动  {url}\n在此窗口按 Ctrl+C 停止。", flush=True)
    if args.open:
        threading.Timer(0.25, webbrowser.open, args=(url,)).start()
    with server:
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
