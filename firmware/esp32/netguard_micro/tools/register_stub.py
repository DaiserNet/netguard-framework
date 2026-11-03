"""Offline registration stub. In-memory state; never replaces NestJS/Prisma.
Bind to 127.0.0.1 by default, explicitly use lab NIC for physical ESP32.
"""
import argparse
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import threading


class RegisterServer(ThreadingHTTPServer):
    def __init__(self, address, mode="ok", fail_first=0):
        super().__init__(address, Handler)
        self.mode, self.fail_first = mode, fail_first
        self.nodes, self.requests = {}, []
        self.lock = threading.Lock()


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def respond(self, code, body):
        raw = json.dumps(body).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        with self.server.lock:
            if self.path == "/stub/stats":
                self.respond(200, {"requests": len(self.server.requests), "nodes": self.server.nodes})
            else:
                self.respond(404, {})

    def do_POST(self):
        if self.path == "/stub/control":
            try:
                n = int(self.headers.get("Content-Length", "0"))
                if not 0 < n <= 256:
                    raise ValueError()
                control = json.loads(self.rfile.read(n))
                if control.get("mode") not in ("ok", "400", "503", "malformed"):
                    raise ValueError()
                with self.server.lock:
                    self.server.mode = control["mode"]
                    self.server.fail_first = 0
                    if control.get("resetRequests"):
                        self.server.requests.clear()
                self.respond(200, {"mode": self.server.mode})
            except (ValueError, TypeError):
                self.respond(400, {})
            return
        if self.path != "/api/v1/nodes/register":
            self.respond(404, {})
            return
        try:
            n = int(self.headers.get("Content-Length", "0"))
            if n < 1 or n > 2048 or self.headers.get("Authorization"):
                raise ValueError()
            data = json.loads(self.rfile.read(n))
            limits = {"nodeId": 50, "firmwareVersion": 50, "ipAddress": 64, "logicalSegment": 100}
            if set(data) != set(limits) or any(not isinstance(data[k], str) or not 0 < len(data[k]) <= v for k, v in limits.items()):
                raise ValueError()
        except (ValueError, TypeError, KeyError):
            self.respond(400, {"message": "Invalid register DTO"})
            return
        with self.server.lock:
            self.server.requests.append(data)
            if self.server.mode == "400":
                self.respond(400, {"message": "Forced permanent validation error"})
                return
            if self.server.mode == "503" or len(self.server.requests) <= self.server.fail_first:
                self.respond(503, {"message": "Temporary outage"})
                return
            now = datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
            old = self.server.nodes.get(data["nodeId"], {})
            result = {"nodeId": data["nodeId"], "firmwareVersion": data["firmwareVersion"],
                      "ip": data["ipAddress"], "logicalSegment": data["logicalSegment"],
                      "status": "ACTIVE", "lastActivityAt": now, "errorReason": None,
                      "registeredAt": old.get("registeredAt", now), "createdAt": old.get("createdAt", now), "updatedAt": now}
            self.server.nodes[data["nodeId"]] = result
            self.respond(200, result if self.server.mode != "malformed" else {"status": "ACTIVE"})


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--bind", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=3000)
    parser.add_argument("--mode", choices=["ok", "400", "503", "malformed"], default="ok")
    parser.add_argument("--fail-first", type=int, default=0)
    args = parser.parse_args()
    server = RegisterServer((args.bind, args.port), args.mode, args.fail_first)
    print(f"Firmware stub only: http://{args.bind}:{args.port}; mode={args.mode}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
