"""Measured HTTP400/503/reboot tests on an already flashed ESP32 and lab stub."""
import argparse
import json
from pathlib import Path
import time
import urllib.request
import serial


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--base", default="http://192.168.50.10:3000")
    p.add_argument("--port", default="COM9")
    args = p.parse_args()
    out = Path("tests/out")
    out.mkdir(exist_ok=True)

    def request(path, data=None):
        body = None if data is None else json.dumps(data).encode()
        req = urllib.request.Request(args.base+path, body, headers={"Content-Type":"application/json"})
        with urllib.request.urlopen(req, timeout=3) as resp:
            return json.load(resp)

    def mode(value):
        request("/stub/control", {"mode":value,"resetRequests":True})

    def capture(name, seconds):
        port = serial.Serial(port=None, baudrate=115200, timeout=.2)
        port.dtr = port.rts = False
        port.port = args.port
        port.open()
        lines = []
        try:
            port.rts = True
            time.sleep(.1)
            port.reset_input_buffer()
            port.rts = False
            end = time.monotonic()+seconds
            with (out / (name+".log")).open("w",encoding="utf8") as f:
                while time.monotonic()<end:
                    text = port.readline(1024).decode("utf8",errors="replace")
                    if text:
                        lines.append(text)
                        f.write(text)
                        if "NG_REG" in text or "NG_HB" in text:
                            print(text,end="",flush=True)
        finally:
            port.close()
        return "".join(lines)

    try:
        mode("400")
        log = capture("http400",38)
        count = request("/stub/stats")["requests"]
        assert count==1 and "HTTP 400" in log, f"HTTP400 requests={count}"
        assert log.count("NG_HB")>=5, "Heartbeat did not continue during HTTP400"
        print("PHYSICAL HTTP400: one request, no repeated invalid data, heartbeat continues",flush=True)
        mode("503")
        log = capture("http503",48)
        count = request("/stub/stats")["requests"]
        assert 4<=count<=6 and log.count("Reintento en")>=4, f"Backoff count={count}"
        assert log.count("NG_HB")>=8, "Heartbeat did not continue during HTTP503"
        print("PHYSICAL HTTP503/backoff: PASS",flush=True)
        mode("ok")
        log = capture("httprecover",20)
        assert "Registro validado" in log, "Registration recovery not confirmed"
        node = request("/stub/stats")["nodes"].get("NG-MICRO-DEV")
        assert node and node["status"]=="ACTIVE", "Missing physical registration"
        created = node["registeredAt"]
        log = capture("httpreboot",20)
        node2 = request("/stub/stats")["nodes"]["NG-MICRO-DEV"]
        assert "Registro validado" in log and node2["registeredAt"]==created, "Upsert/restart failed"
        print("PHYSICAL recovery + reboot/upsert: PASS",flush=True)
    finally:
        mode("ok")


if __name__ == "__main__":
    main()
