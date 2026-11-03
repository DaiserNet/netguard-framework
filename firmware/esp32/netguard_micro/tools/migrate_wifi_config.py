"""Move mistakenly entered Wi-Fi Kconfig defaults to ignored local sdkconfig.
Never prints the values. Run only when those defaults are the intended local AP.
"""
import json
from pathlib import Path
import re

root = Path(__file__).resolve().parents[1]
kconfig = root / "main/Kconfig.projbuild"
source = kconfig.read_text(encoding="utf-8-sig")
replacements = {}
for field in ("NG_WIFI_SSID", "NG_WIFI_PASSWORD"):
    pattern = r'(config ' + field + r'\s+.*?\bdefault )(\"(?:[^\"\\]|\\.)*\")'
    match = re.search(pattern, source, re.S)
    if not match or not json.loads(match[2]):
        raise SystemExit("Expected nonempty local Wi-Fi defaults; no files changed")
    replacements["CONFIG_" + field] = match[2]
    source = source[:match.start(2)] + '\"\"' + source[match.end(2):]
path = root / "sdkconfig"
lines = []
for line in path.read_text().splitlines():
    key = line.split("=", 1)[0]
    if key in replacements:
        if lines and lines[-1].strip() == "# default:":
            lines.pop()
        line = key + "=" + replacements.pop(key)
    lines.append(line)
lines.extend(k + "=" + v for k, v in replacements.items())
path.write_text("\n".join(lines)+"\n")
kconfig.write_text(source)
print("Local Wi-Fi configuration saved in ignored sdkconfig; source defaults cleared. No values displayed.")
