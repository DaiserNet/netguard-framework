"""Exercise MQTT session takeover/reconnection on the dedicated physical dev node only."""
import json
from pathlib import Path
import time
import socket
import uuid
from lab_check import env_file
from mqtt5_wire import Client

root=Path(__file__).resolve().parents[1]
lab=root.parents[3]/"netguard-test-lab-lite"
values=env_file(lab/".env")
ca=lab/".secrets/certs/ca.crt"
with Client("192.168.50.10",8883,ca,values["BACKEND_MQTT_USERNAME"],values["BACKEND_MQTT_PASSWORD"],
            "reconnect-observer-"+uuid.uuid4().hex[:8]) as observer:
    observer.subscribe("netguard/v1/nodes/NG-MICRO-DEV/heartbeat")
    observer.message()
    with Client("192.168.50.10",8883,ca,values["PHYSICAL_MICRO_USERNAME"],
                values["PHYSICAL_MICRO_PASSWORD"],"NG-MICRO-DEV"):
        time.sleep(.5)
    beats=[]
    observer.sock.settimeout(1)
    end=time.monotonic()+35
    while len(beats)<6 and time.monotonic()<end:
        try:
            topic,payload=observer.message()
        except socket.timeout:
            continue
        data=json.loads(payload)
        if data.get("nodeId")=="NG-MICRO-DEV" and data.get("firmwareVersion"):
            beats.append(time.monotonic())
    assert len(beats)==6,"No heartbeat recovery"
    intervals=[b-a for a,b in zip(beats,beats[1:])][-3:]
    assert all(2.8<=p<=5.5 for p in intervals),intervals
    print("PHYSICAL MQTT reconnect + single heartbeat sequence PASS; settled intervals:",intervals)
