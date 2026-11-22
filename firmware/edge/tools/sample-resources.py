#!/usr/bin/env python3
"""Sample one Linux process and NG-Edge state directories as JSON lines."""

import argparse
import datetime
import json
import os
from pathlib import Path
import stat
import sys
import time


def storage(directory):
    count = size = blocks = 0
    try:
        with os.scandir(directory) as entries:
            for entry in entries:
                try:
                    info = entry.stat(follow_symlinks=False)
                except FileNotFoundError:
                    continue  # A temporary or delivered file may be removed.
                if stat.S_ISREG(info.st_mode):
                    count += 1
                    size += info.st_size
                    blocks += info.st_blocks
    except FileNotFoundError:
        pass  # An optional state directory may not have been created yet.
    return {"files": count, "bytes": size, "allocated_bytes": blocks * 512}


def sample(process):
    # /proc/PID/stat encloses comm in parentheses; comm may contain spaces or ')'.
    fields = (process / "stat").read_text().rsplit(")", 1)[1].split()
    fds = list((process / "fd").iterdir())
    sockets = 0
    for fd in fds:
        try:
            sockets += os.readlink(fd).startswith("socket:[")
        except FileNotFoundError:
            continue  # Go can close an fd while the sample is in progress.
    children = set()
    for thread in (process / "task").iterdir():
        try:
            children.update((thread / "children").read_text().split())
        except FileNotFoundError:
            continue
    return {
        "start_ticks": int(fields[19]),
        "cpu_ticks": int(fields[11]) + int(fields[12]),
        "rss_bytes": int(fields[21]) * os.sysconf("SC_PAGE_SIZE"),
        "threads": int(fields[17]),
        "fds": len(fds),
        "sockets": sockets,
        "children": len(children),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pid", type=int)
    parser.add_argument("--state", type=Path, default=Path("/var/lib/ng-edge"))
    parser.add_argument("--interval", type=float, default=2.0)
    parser.add_argument("--count", type=int, default=60)
    args = parser.parse_args()
    if args.pid < 1 or not 0.25 <= args.interval <= 60 or not 1 <= args.count <= 7200:
        parser.error("require a positive PID, interval 0.25..60 seconds and count 1..7200")
    process = Path("/proc") / str(args.pid)
    previous = None
    previous_time = None
    ticks_per_second = os.sysconf("SC_CLK_TCK")
    try:
        for index in range(args.count):
            current = sample(process)
            now = time.monotonic()
            cpu_percent = None
            if previous is not None:
                if current["start_ticks"] != previous["start_ticks"]:
                    raise RuntimeError("PID was reused during the sample")
                cpu_delta = (current["cpu_ticks"] - previous["cpu_ticks"]) / ticks_per_second
                cpu_percent = round(100 * cpu_delta / (now - previous_time), 2)
            row = {
                "time": datetime.datetime.now(datetime.timezone.utc).isoformat(),
                "pid": args.pid, "cpu_percent_one_core": cpu_percent, **current,
                "outbox": storage(args.state / "outbox"),
                "pcap": storage(args.state / "pcap"),
            }
            print(json.dumps(row), flush=True)
            previous, previous_time = current, now
            if index + 1 < args.count:
                time.sleep(args.interval)
    except (OSError, RuntimeError) as error:
        print(f"sample-resources: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
