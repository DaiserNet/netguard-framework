"""Serial evidence and explicit resets for bounded physical acceptance tests."""
import argparse
import json
from pathlib import Path
import select
import sys
import time

import serial


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--port', default='/dev/ttyUSB0')
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--seconds', type=int, default=600)
    args = parser.parse_args()
    if not 0 < args.seconds <= 1200:
        parser.error('seconds must be 1..1200')
    args.out.parent.mkdir(parents=True, exist_ok=True)
    port = serial.Serial(port=None, baudrate=115200, timeout=0, exclusive=True)
    port.dtr = port.rts = False
    port.port = args.port
    port.open()

    def emit(kind, **data):
        print(json.dumps(dict(kind=kind, at=time.time()*1000, **data)), flush=True)

    pending = b''
    release = None
    try:
        with args.out.open('w', encoding='utf8') as log:
            emit('ready')
            end = time.monotonic()+args.seconds
            while time.monotonic() < end:
                if release is not None and time.monotonic() >= release:
                    port.rts = False
                    release = None
                    emit('released')
                if select.select([sys.stdin], [], [], .02)[0]:
                    line = sys.stdin.readline()
                    if not line:
                        break
                    command = json.loads(line)
                    if command['action'] == 'stop':
                        break
                    if command['action'] in ('reset', 'hold'):
                        duration = .15 if command['action'] == 'reset' else float(command['seconds'])
                        if not .1 <= duration <= 60:
                            raise ValueError('reset hold must be .1..60 seconds')
                        port.rts = True
                        release = time.monotonic()+duration
                        emit('reset', seconds=duration)
                data = port.read(max(1, port.in_waiting))
                pending += data
                while b'\n' in pending:
                    line, pending = pending.split(b'\n', 1)
                    text = line.decode('utf8', errors='replace').rstrip('\r')
                    log.write(text+'\n')
                    log.flush()
                    if 'NG_' in text or 'Guru Meditation' in text or 'Backtrace:' in text:
                        emit('line', line=text)
    finally:
        port.rts = False
        port.close()


if __name__ == '__main__':
    main()
