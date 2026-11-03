"""Checks existing lab services from host. Never claims an ESP32 ran these tests."""
import argparse
import json
from pathlib import Path
import socket
import ssl
import time
import uuid
from mqtt5_wire import Client


def env_file(path):
    # Lab init.sh generates unquoted KEY=value. Never print returned dictionary.
    return dict(line.split("=", 1) for line in Path(path).read_text().splitlines()
                if line and not line.startswith("#") and "=" in line)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--lab", type=Path, default=Path(__file__).resolve().parents[5] / "netguard-test-lab-lite")
    parser.add_argument("--host", default="192.168.50.10")
    parser.add_argument("--closed-port", type=int, default=6553)
    args = parser.parse_args()
    ca = args.lab / ".secrets/certs/ca.crt"
    print("HOST service checks only; not firmware/hardware evidence", flush=True)
    for port, expected in [(8088, True), (args.closed_port, False)]:
        start = time.monotonic()
        with socket.socket() as sock:
            sock.settimeout(.5)
            result = sock.connect_ex((args.host, port))
        assert (result == 0) == expected, f"Unexpected socket state port={port} errno={result}"
        print(f"TCP {args.host}:{port} connected={result == 0} errno={result} ms={(time.monotonic()-start)*1000:.2f}", flush=True)
    context = ssl.create_default_context(cafile=str(ca))
    with socket.create_connection((args.host, 8883), timeout=3) as raw:
        with context.wrap_socket(raw, server_hostname=args.host) as tls:
            print("TLS chain/SAN verified:", tls.version(), flush=True)
    values = env_file(args.lab / ".env")
    suffix = uuid.uuid4().hex[:10]
    with Client(args.host, 8883, ca, values["BACKEND_MQTT_USERNAME"], values["BACKEND_MQTT_PASSWORD"], "fw-check-api-"+suffix) as api:
        topic = "netguard/v1/nodes/NG-MICRO-DEV/heartbeat"
        api.subscribe(topic)
        with Client(args.host, 8883, ca, values["PHYSICAL_MICRO_USERNAME"], values["PHYSICAL_MICRO_PASSWORD"], "fw-check-node-"+suffix) as node:
            # Dedicated dev identity; no register or command is emitted by service check.
            node.publish(topic, json.dumps({"nodeId": "NG-MICRO-DEV", "status": "ACTIVE", "provenance": "HOST_TRANSPORT_CHECK"}))
            received_topic, payload = api.message()
            assert received_topic == topic and json.loads(payload)["provenance"] == "HOST_TRANSPORT_CHECK"
            print("MQTT5 TLS QoS1 heartbeat roundtrip with existing dev ACL: PASS", flush=True)
            try:
                node.publish("netguard/nodes/NG-MICRO-DEV/heartbeat", "{}")
            except (RuntimeError, OSError):
                print("Backend namespace denied by Lite ACL: confirmed", flush=True)
            else:
                raise AssertionError("Lite unexpectedly accepted Backend namespace; inspect actual ACL")


if __name__ == "__main__":
    main()
