"""Physical firmware integration, only when an ESP32 is already provisioned.
Uses the existing Lite broker/ACL and firmware RUN_AUDIT payload.
Fails on missing device; never silently substitutes a simulator.
"""
import argparse
from datetime import datetime, timezone
import json
from pathlib import Path
import socket
import time
import uuid
from lab_check import env_file
from mqtt5_wire import Client


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--lab", type=Path, default=Path(__file__).resolve().parents[5] / "netguard-test-lab-lite")
    parser.add_argument("--host", default="192.168.50.10")
    parser.add_argument("--node", default="NG-MICRO-DEV")
    parser.add_argument("--repeat", type=int, default=1)
    args = parser.parse_args()
    if not 1 <= args.repeat <= 100:
        parser.error("repeat must be 1..100")
    values = env_file(args.lab / ".env")
    prefix = f"netguard/v1/nodes/{args.node}/"
    with Client(args.host, 8883, args.lab / ".secrets/certs/ca.crt", values["BACKEND_MQTT_USERNAME"],
                values["BACKEND_MQTT_PASSWORD"], "physical-check-"+uuid.uuid4().hex[:8]) as api:
        api.subscribe(prefix+"heartbeat")
        api.subscribe(prefix+"results")
        beats = []
        deadline = time.monotonic()+16
        while len(beats)<3 and time.monotonic()<deadline:
            topic, payload = api.message()
            if topic.endswith("heartbeat"):
                data = json.loads(payload)
                if data.get("nodeId") == args.node and data.get("firmwareVersion"):
                    beats.append(time.monotonic())
        assert len(beats)==3, "No three firmware heartbeats (do not run host lab_check concurrently)"
        periods = [b-a for a,b in zip(beats,beats[1:])]
        assert all(3 <= p <= 5.5 for p in periods), periods
        print("Physical MQTT heartbeat intervals:", periods, flush=True)
        results_seen = set()

        def command(recon=False):
            return dict(command="RUN_AUDIT", executionId=str(uuid.uuid4()), testCaseId="fw-physical",
                        auditId="authorized-lite", nodeId=args.node, vector="RECONNAISSANCE" if recon else "CONNECTIVITY",
                        targetId="lab-host", targetIp=args.host, protocol="TCP", port=None if recon else 8088,
                        parameters={"timeoutMs":5000, **({"ports":[8088,6553]} if recon else {})},
                        timestamp=datetime.now(timezone.utc).isoformat().replace("+00:00","Z"))

        def await_result(execution):
            end = time.monotonic()+12
            while time.monotonic()<end:
                topic, raw = api.message()
                if not topic.endswith("results"):
                    continue
                result = json.loads(raw)
                if result.get("executionId") in results_seen:
                    continue  # QoS1 can redeliver the same result; does not imply re-execution.
                assert result.get("executionId")==execution, result
                results_seen.add(execution)
                return result
            raise AssertionError("No correlated result")

        for _ in range(args.repeat):
            for recon in (False, True):
                cmd = command(recon)
                api.publish(prefix+"commands",json.dumps(cmd))
                result = await_result(cmd["executionId"])
                assert result["ports"][0]["observed"]=="ALLOWED", result
                if recon:
                    assert result["ports"][1]["observed"]=="BLOCKED", result
                    assert result["ports"][1]["diagnostic"] in ("CONNECTION_REFUSED", "TIMEOUT"), result
                print("Physical correlated result:",cmd["executionId"],flush=True)
        # Re-send last command and send invalid / out-of-policy payloads.
        api.publish(prefix+"commands",json.dumps(cmd))
        invalid = command()
        invalid["targetIp"]="192.168.50.11"
        api.publish(prefix+"commands",json.dumps(invalid))
        invalid_port = command()
        invalid_port["port"]=80
        api.publish(prefix+"commands",json.dumps(invalid_port))
        for ports in ([], [8088]*9):
            bad_recon=command(True)
            bad_recon["parameters"]["ports"]=ports
            api.publish(prefix+"commands",json.dumps(bad_recon))
        api.publish(prefix+"commands","{bad-json")
        print("Duplicate/invalid commands sent. Verify serial rejection and packet capture: no further NG_TCP probes.",flush=True)
        print("No result alone is not evidence of zero traffic; capture/serial verification remains required.",flush=True)


if __name__ == "__main__":
    main()
