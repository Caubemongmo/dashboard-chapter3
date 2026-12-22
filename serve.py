"""Serve only this dashboard on localhost and open it in the default browser."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import argparse
import json
import sys
import urllib.request
import webbrowser

ROOT = Path(__file__).resolve().parent / 'dist'

class Handler(SimpleHTTPRequestHandler):
    # Khai báo rõ kiểu tệp: trên một số máy Windows, Registry gán .js là text/plain và nosniff sẽ chặn script.
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
    }

    def log_message(self, format, *args):
        if sys.stderr is not None:
            super().log_message(format, *args)

    def do_GET(self):
        if self.path == '/dashboard-health':
            body = json.dumps({'app': 'chapter3-airline-dashboard', 'version': 1}).encode()
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        super().do_GET()

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        super().end_headers()

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--no-open', action='store_true')
    args = parser.parse_args()
    for port in range(8763, 8774):
        url = f'http://127.0.0.1:{port}'
        try:
            with urllib.request.urlopen(url + '/dashboard-health', timeout=.3) as resp:
                if json.load(resp).get('app') == 'chapter3-airline-dashboard':
                    if not args.no_open:
                        webbrowser.open(url)
                    if sys.stdout is not None:
                        print('Already running:', url, flush=True)
                    return
        except Exception:
            pass
        try:
            server = ThreadingHTTPServer(('127.0.0.1', port), partial(Handler, directory=str(ROOT)))
            break
        except OSError:
            continue
    else:
        raise SystemExit('No available port from 8763 to 8773. Open dist/index.html directly.')
    if sys.stdout is not None:
        print('Dashboard:', url, flush=True)
    if not args.no_open:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()

if __name__ == '__main__':
    main()
