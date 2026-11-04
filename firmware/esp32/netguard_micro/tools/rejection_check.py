"""Physical validation + fragmentation with packet capture on the authorized lab NIC.
Tests only current Lite dev node/host. Requires Wireshark/Npcap installed.
"""
from datetime import datetime, timezone
import argparse
import ipaddress
import json
import os
from pathlib import Path
import socket
import subprocess
import time
import uuid
from lab_check import env_file
from mqtt5_wire import Client

parser=argparse.ArgumentParser()
parser.add_argument("--replay",action="store_true",help="Replay last captured execution after device resets")
parser.add_argument("--node-ip",default="192.168.50.253",help="Actual DHCP address from device serial log")
parser.add_argument("--interface",type=int,default=9,help="Authorized Ethernet interface from dumpcap -D")
args=parser.parse_args()
node_ip=ipaddress.ip_address(args.node_ip)
if node_ip.version!=4 or not node_ip.is_private or not 1<=args.interface<=64:
    parser.error("Use the actual private IPv4 and authorized lab interface")

root=Path(__file__).resolve().parents[1]
lab=root.parents[3]/"netguard-test-lab-lite"
out=root/"tests/out"
out.mkdir(exist_ok=True)
pcap=out/("replay.pcapng" if args.replay else "rejections.pcapng")
values=env_file(lab/".env")
prefix="netguard/v1/nodes/NG-MICRO-DEV/"
hidden=subprocess.CREATE_NO_WINDOW if os.name=="nt" else 0


def command():
    return dict(command="RUN_AUDIT",executionId=str(uuid.uuid4()),testCaseId="physical-negative",
        auditId="authorized-lite",nodeId="NG-MICRO-DEV",vector="CONNECTIVITY",targetId="lab-host",
        targetIp="192.168.50.10",protocol="TCP",port=8088,parameters={"timeoutMs":5000},
        timestamp=datetime.now(timezone.utc).isoformat().replace("+00:00","Z"))


with Client("192.168.50.10",8883,lab/".secrets/certs/ca.crt",values["BACKEND_MQTT_USERNAME"],
            values["BACKEND_MQTT_PASSWORD"],"negative-check-"+uuid.uuid4().hex[:8]) as api:
    api.subscribe(prefix+"results")
    capture=subprocess.Popen(["C:/Program Files/Wireshark/dumpcap.exe","-i",str(args.interface),"-f",
        "src host "+str(node_ip)+" and tcp","-a","duration:25","-w",str(pcap)],
        stdout=subprocess.PIPE,stderr=subprocess.PIPE,creationflags=hidden)
    try:
        time.sleep(1)
        if capture.poll() is not None:
            raise RuntimeError("Packet capture did not start; inspect lab NIC/Npcap")

        def run(cmd):
            api.publish(prefix+"commands",json.dumps(cmd))
            topic,raw=api.message()
            result=json.loads(raw)
            assert result["executionId"]==cmd["executionId"] and result["ports"][0]["observed"]=="ALLOWED",result

        control=command()
        run(control)
        api.publish(prefix+"commands",json.dumps(control))
        for kind in ("ip","port","empty","excess","json"):
            bad=command()
            if kind=="ip": bad["targetIp"]="192.168.50.11"
            if kind=="port": bad["port"]=80
            if kind in ("empty","excess"):
                bad["vector"]="RECONNAISSANCE"
                bad["parameters"]["ports"]=[] if kind=="empty" else [8088]*9
            api.publish(prefix+"commands","{bad" if kind=="json" else json.dumps(bad))
        fragment=json.loads((out/"replay-command.json").read_text()) if args.replay else command()
        if not args.replay:
            fragment["padding"]="x"*1200
        assert 1024<len(json.dumps(fragment).encode())<=2048
        if args.replay:
            api.publish(prefix+"commands",json.dumps(fragment))
        else:
            run(fragment)
            (out/"replay-command.json").write_text(json.dumps(fragment))
        api.sock.settimeout(2)
        try:
            api.message()
        except socket.timeout:
            pass
        else:
            raise AssertionError("Unexpected extra result after rejected commands")
        capture.wait(timeout=30)
        assert capture.returncode==0,"Capture failed"
    finally:
        if capture.poll() is None:
            capture.terminate()
            capture.wait(timeout=5)
        capture.communicate()

ports=subprocess.check_output(["C:/Program Files/Wireshark/tshark.exe","-n","-r",str(pcap),"-Y",
    "tcp.flags.syn == 1 && tcp.flags.ack == 0","-T","fields","-e","tcp.dstport"],
    text=True,creationflags=hidden).splitlines()
assert ports.count("8088")== (1 if args.replay else 2), f"Unexpected positive control/replay SYN counts={len(ports)}"
assert "80" not in ports and "6553" not in ports, "Rejected command emitted TCP probe"
(out/("replay-summary.json" if args.replay else "rejections-summary.json")).write_text(json.dumps({
    "controlExecutionId":control["executionId"],"fragmentExecutionId":fragment["executionId"],
    "replay":args.replay,"syn8088":ports.count("8088"),"syn80":ports.count("80"),
    "completedAt":datetime.now(timezone.utc).isoformat()},indent=2))
print("PHYSICAL PASS: persisted execution not repeated after resets" if args.replay else "PHYSICAL PASS: two authorized connections (one fragmented MQTT payload), no SYN to rejected host port80; duplicate not re-executed")
print("Capture scope: Ethernet host NIC. Rejected IP .11 additionally requires serial/code or AP capture; switched LAN visibility is limited.")
