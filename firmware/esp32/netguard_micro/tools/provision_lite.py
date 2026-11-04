"""Create ignored local Lite profile. Preserves existing Wi-Fi configuration.
Copies only public CA and this device's dev credential; never prints passwords.
"""
import argparse
import json
import ipaddress
from pathlib import Path
import shutil
import time
from lab_check import env_file


def main():
    root = Path(__file__).resolve().parents[1]
    parser = argparse.ArgumentParser()
    parser.add_argument("--lab", type=Path, default=root.parents[3] / "netguard-test-lab-lite")
    parser.add_argument("--host", default="192.168.50.252")
    parser.add_argument("--replace-ca", action="store_true", help="Back up and replace the public CA for Lite")
    parser.add_argument("--activate", action="store_true", help="Back up sdkconfig and activate the local Lite profile")
    parser.add_argument("--direct", action="store_true")
    parser.add_argument("--unity", action="store_true")
    args = parser.parse_args()
    host=ipaddress.ip_address(args.host)
    if host.version!=4 or not host.is_private:
        parser.error("Use a private IPv4 for the lab laptop")
    original = (root / "sdkconfig").read_text()
    config = dict(line.split("=", 1) for line in original.splitlines() if line.startswith("CONFIG_") and "=" in line)
    for field in ("CONFIG_NG_WIFI_SSID", "CONFIG_NG_WIFI_PASSWORD"):
        if not json.loads(config.get(field, '""')):
            raise SystemExit(f"Configure {field} locally using menuconfig first")
    values = env_file(args.lab / ".env")
    if values["PHYSICAL_MICRO_USERNAME"] != "ng-micro-dev":
        raise SystemExit("Inspect dev username/ACL mismatch before provisioning")
    overrides = dict(
        CONFIG_NG_NODE_ID=json.dumps("NG-MICRO-DEV"),
        CONFIG_NG_MQTT_URI=json.dumps(f"mqtts://{args.host}:8883"),
        CONFIG_NG_MQTT_USERNAME=json.dumps(values["PHYSICAL_MICRO_USERNAME"]),
        CONFIG_NG_MQTT_PASSWORD=json.dumps(values["PHYSICAL_MICRO_PASSWORD"]),
        CONFIG_NG_SEGMENT_ID=json.dumps("laboratorio-b"),
        CONFIG_NG_ALLOWED_TARGET=json.dumps(args.host),
        CONFIG_NG_ALLOWED_PORTS=json.dumps("8088,6553"),
        CONFIG_NG_REGISTER_URL=json.dumps(""),
        CONFIG_NG_NTP_SERVER=json.dumps(""),
        CONFIG_NG_INITIAL_UNIX_TIME=json.dumps(str(int(time.time()))),
        CONFIG_NG_LAB_TOPICS="y", CONFIG_MQTT_PROTOCOL_5="y",
        CONFIG_MQTT_USE_CUSTOM_CONFIG="y", CONFIG_MQTT_REPORT_DELETED_MESSAGES="y",
        CONFIG_MQTT_OUTBOX_EXPIRED_TIMEOUT_MS="60000",
        CONFIG_NG_TCP_SELF_TEST="y" if args.direct else "n",
        CONFIG_NG_RUN_UNITY="y" if args.unity else "n",
    )
    kept = []
    for line in original.splitlines():
        key = line.split("=", 1)[0] if line.startswith("CONFIG_") else line[2:].split(" ",1)[0] if line.startswith("# CONFIG_") else None
        if key not in overrides:
            kept.append(line)
    kept += [f"{k}={v}" for k, v in overrides.items()]
    secrets = root / "secrets"
    secrets.mkdir(exist_ok=True)
    ca = secrets / "ca.pem"
    source_ca = args.lab / ".secrets/certs/ca.crt"
    if ca.exists() and ca.read_bytes() != source_ca.read_bytes():
        if not args.replace_ca:
            raise SystemExit("Existing CA differs; use --replace-ca to preserve a backup and select Lite")
        backup=secrets / "ca.before-lite.pem"
        if not backup.exists(): shutil.copyfile(ca, backup)
        shutil.copyfile(source_ca, ca)
    if not ca.exists():
        shutil.copyfile(source_ca, ca)
    (root / "sdkconfig.local.lite").write_text("\n".join(kept)+"\n")
    (root / "sdkconfig.local.lite").chmod(0o600)
    if args.activate:
        backup=secrets / "sdkconfig.before-lite"
        if not backup.exists(): backup.write_text(original); backup.chmod(0o600)
        shutil.copyfile(root / "sdkconfig.local.lite", root / "sdkconfig")
        (root / "sdkconfig").chmod(0o600)
    print("Created ignored sdkconfig.local.lite; Wi-Fi preserved, dev credential not displayed; public CA available")
    print(f"Development only: NG-MICRO-DEV, exact target {args.host} ports 8088,6553")


if __name__ == "__main__":
    main()
