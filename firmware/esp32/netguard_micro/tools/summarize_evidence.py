"""Summarize measured serial evidence; never substitutes it with expected values."""
import json
from pathlib import Path
import re

out=Path(__file__).resolve().parents[1]/"tests/out"
text=(out/"repeated-physical.log").read_text(errors="replace")
probes=re.findall(r"NG_TCP: exec=(\S+) dst=([\d.]+):(\d+) observed=(\w+) diagnostic=(\w+) errno=(-?\d+) us=(\d+)",text)
metrics=[tuple(map(int,m)) for m in re.findall(r"NG_WORK: heap=(\d+) min_heap=(\d+) stack_free=(\d+)",text)]
beats=[tuple(map(int,m)) for m in re.findall(r"I \((\d+)\) NG_HB: queued=(\d+) failed=(\d+) stack_free=(\d+)",text)]
if not probes or not metrics or not beats:
    raise SystemExit("Missing measured serial records")
summary={
    "executions":len({p[0] for p in probes}),"probes":len(probes),
    "allowed":sum(p[3]=="ALLOWED" for p in probes),"blocked":sum(p[3]=="BLOCKED" for p in probes),
    "heapRange":[min(m[0] for m in metrics),max(m[0] for m in metrics)],
    "minHeap":min(m[1] for m in metrics),"workerStackFreeMin":min(m[2] for m in metrics),
    "heartbeatStackFreeMin":min(b[3] for b in beats),"heartbeatPublicationFailuresMax":max(b[2] for b in beats),
    "heartbeatPeriodsMs":sorted({b[0]-a[0] for a,b in zip(beats,beats[1:])}),
    "rejectedCommands":text.count("Comando rechazado:"),"duplicates":text.count("Duplicado "),
    "scope":"ESP32 serial evidence for repeated-physical.log only"
}
(out/"evidence-summary.json").write_text(json.dumps(summary,indent=2))
print(json.dumps(summary,indent=2))
