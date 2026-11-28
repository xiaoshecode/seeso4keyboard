"""Run the typing demo locally and follow new rows in the native SeeSo gaze log."""
import argparse
import json
import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import time
from urllib.parse import urlsplit


class GazeTail:
    """Read complete CSV lines and detect a restart when the writer replaces its log."""

    def __init__(self, path):
        self.path = path
        self.identity = None
        self.offset = 0
        self.anchor = b""
        try:
            with path.open("rb") as stream:
                info = os.fstat(stream.fileno())
                self.identity = (info.st_dev, info.st_ino)
                stream.seek(max(0, info.st_size - 4096))
                start = stream.tell()
                end = stream.read().rfind(b"\n")
                if end >= 0:
                    self.offset = start + end + 1
                    self.update_anchor(stream)
        except FileNotFoundError:
            pass

    def update_anchor(self, stream):
        length = min(64, self.offset)
        stream.seek(self.offset - length)
        self.anchor = stream.read(length)

    def read(self):
        try:
            with self.path.open("rb") as stream:
                info = os.fstat(stream.fileno())
                identity = (info.st_dev, info.st_ino)
                stream.seek(self.offset - len(self.anchor))
                replaced = self.identity is not None and (
                    self.identity != identity or info.st_size < self.offset
                    or stream.read(len(self.anchor)) != self.anchor
                )
                if replaced:
                    self.offset = 0
                    self.anchor = b""
                self.identity = identity
                stream.seek(self.offset)
                data = stream.read(65536)
                last_newline = data.rfind(b"\n")
                if last_newline < 0:
                    return replaced, []
                complete = data[:last_newline + 1]
                self.offset += len(complete)
                self.anchor = (self.anchor + complete)[-64:]
                return replaced, complete.decode("utf-8", errors="replace").splitlines()
        except FileNotFoundError:
            return False, []


class DemoHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, gaze_file, **kwargs):
        self.gaze_file = gaze_file
        super().__init__(*args, directory=str(Path(__file__).resolve().parent), **kwargs)

    def do_GET(self):
        if urlsplit(self.path).path != "/live":
            return super().do_GET()

        tail = GazeTail(self.gaze_file)
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        heartbeat = 0
        try:
            while True:
                reset, lines = tail.read()
                now = time.monotonic()
                if reset or lines:
                    message = json.dumps({"reset": reset, "lines": lines})
                    self.wfile.write(("data: " + message + "\n\n").encode("utf-8"))
                    heartbeat = now
                elif now - heartbeat >= 1.0:
                    self.wfile.write(b": waiting\n\n")
                    heartbeat = now
                else:
                    time.sleep(0.04)
                    continue
                self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError):
            pass


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--gaze", type=Path, default=Path("gaze.csv"), help="path to the native gaze.csv")
    parser.add_argument("--port", type=int, default=8765)
    args = parser.parse_args()
    handler = partial(DemoHandler, gaze_file=args.gaze.resolve())
    with ThreadingHTTPServer(("127.0.0.1", args.port), handler) as server:
        print(f"Open http://127.0.0.1:{server.server_port}/", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
