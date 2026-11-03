"""Check local passwords are absent from Git-visible firmware files; no values printed."""
import json
from pathlib import Path
import subprocess

root = Path(__file__).resolve().parents[1]
repo = root.parents[2]
secrets = set()
for config in root.glob("sdkconfig*"):
    if config.is_file():
        for line in config.read_text(errors="replace").splitlines():
            if line.startswith(("CONFIG_NG_WIFI_PASSWORD=", "CONFIG_NG_MQTT_PASSWORD=")):
                value = json.loads(line.split("=",1)[1])
                if value:
                    secrets.add(value.encode())
names = subprocess.check_output(["git", "ls-files", "--cached", "--others", "--exclude-standard", "--", "firmware/esp32"], cwd=repo, text=True).splitlines()
found = []
for name in names:
    p = repo / name
    if p.is_file() and any(value in p.read_bytes() for value in secrets):
        found.append(name)
if found:
    raise SystemExit("Local secret found in Git-visible file(s): " + ", ".join(found))
print(f"PASS: local passwords absent from {len(names)} Git-visible firmware files")
