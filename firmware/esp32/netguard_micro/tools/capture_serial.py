"""Bounded serial capture using pyserial from the installed ESP-IDF Python env."""
import argparse
import os
import shutil
import subprocess
from pathlib import Path
import time
import serial


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", default="/dev/ttyUSB0" if os.name=="posix" else "COM9")
    parser.add_argument("--seconds", type=float, default=45)
    parser.add_argument("--out", type=Path, default=Path("tests/out/serial.log"))
    parser.add_argument("--reset", action="store_true")
    args = parser.parse_args()
    if not 0 < args.seconds <= 600:
        parser.error("seconds must be 0..600")
    args.out.parent.mkdir(parents=True, exist_ok=True)
    if os.name=="posix" and shutil.which("fuser"):
        used=subprocess.run(["fuser",args.port],stdout=subprocess.PIPE,stderr=subprocess.DEVNULL)
        if used.returncode==0:
            raise SystemExit("Serial port is in use; finish flashing/close its owner before monitoring")
    port = serial.Serial(port=None, baudrate=115200, timeout=.2,
                        **({"exclusive":True} if os.name=="posix" else {}))
    port.dtr = port.rts = False
    port.port = args.port
    port.open()
    try:
        port.reset_input_buffer()
        if args.reset:
            port.rts = True
            time.sleep(.1)
            port.reset_input_buffer()
            port.rts = False
        end = time.monotonic() + args.seconds
        with args.out.open("w", encoding="utf8") as log:
            while time.monotonic() < end:
                line = port.readline(1024).decode("utf8", errors="replace")
                if line:
                    log.write(line)
                    log.flush()
                    if line.startswith(("I (", "W (", "E (", "./tests/", "Guru", "Backtrace", "14 Tests")):
                        print(line, end="", flush=True)
    finally:
        port.close()


if __name__ == "__main__":
    main()
