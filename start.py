#!/usr/bin/env python3
"""烬誓：无王之环 — 无额外依赖的本地启动器。"""
import argparse
import errno
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit
import sys
import threading
import webbrowser


class GameRequestHandler(SimpleHTTPRequestHandler):
    def translate_path(self, path):
        root = Path(self.directory).resolve()
        name = unquote(urlsplit(path).path).lstrip('/')
        base = root / 'assets' if name.startswith('assets/') else root / 'build'
        relative = name[7:] if name.startswith('assets/') else name or 'index.html'
        target = (base / relative).resolve()
        if not target.is_relative_to(base.resolve()):
            return str(base / '__invalid_path__')
        return str(target)

    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache')
        self.send_header('X-Content-Type-Options', 'nosniff')
        super().end_headers()

    def log_message(self, message, *args):
        # Keep the launch terminal readable while the game loads its local art.
        return

    def log_error(self, message, *args):
        print("资源载入提示：" + message % args, file=sys.stderr, flush=True)


def main():
    parser = argparse.ArgumentParser(description="启动《烬誓：无王之环》的本地游戏服务。")
    parser.add_argument("--port", type=int, default=8080, help="本地端口，默认8080")
    parser.add_argument("--no-browser", action="store_true", help="启动服务，但不自动打开浏览器")
    args = parser.parse_args()
    if not 1 <= args.port <= 65535:
        parser.error("端口必须在1至65535之间。")

    project_dir = Path(__file__).resolve().parent
    if not (project_dir / "build" / "index.html").is_file():
        print("找不到已构建的游戏。请在项目目录运行 npm ci 与 npm run build。", file=sys.stderr)
        return 1

    handler = partial(GameRequestHandler, directory=str(project_dir))
    try:
        server = ThreadingHTTPServer(("127.0.0.1", args.port), handler)
    except OSError as error:
        if error.errno == errno.EADDRINUSE or getattr(error, "winerror", None) == 10048:
            print("端口{}已被占用。请关闭旧服务，或运行：".format(args.port), file=sys.stderr)
            print("python3 start.py --port {}".format(args.port + 1 if args.port < 65535 else 8080), file=sys.stderr)
        else:
            print("无法启动本地服务：{}".format(error), file=sys.stderr)
        return 1

    url = "http://localhost:{}/".format(args.port)
    print("烬誓：无王之环", flush=True)
    print("游戏已就绪：{}".format(url), flush=True)
    print("保留此窗口即可继续提供本地资源。按Ctrl+C结束服务。", flush=True)

    if not args.no_browser:
        def open_game():
            try:
                if not webbrowser.open(url, new=2):
                    print("请手动在浏览器中打开：{}".format(url), flush=True)
            except Exception:
                print("请手动在浏览器中打开：{}".format(url), flush=True)

        opener = threading.Timer(0.4, open_game)
        opener.daemon = True
        opener.start()

    try:
        server.serve_forever(poll_interval=0.3)
    except KeyboardInterrupt:
        print("\n本地服务已停止。", flush=True)
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
