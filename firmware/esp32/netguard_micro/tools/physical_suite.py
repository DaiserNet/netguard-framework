"""Exercise the real ESP32 through the native backend broker; no simulator fallback.

Run with the ESP-IDF Python environment. Credentials stay in the supplied .env;
the JSONL evidence contains only commands, observations and node metadata.
"""
import argparse
from contextlib import ExitStack
from datetime import datetime, timedelta, timezone
import json
import re
from pathlib import Path
import socket
import time
import uuid
import urllib.request

from lab_check import env_file
from mqtt5_wire import Client


def main():
    parser = argparse.ArgumentParser()
    cmake=(Path(__file__).resolve().parents[1]/'CMakeLists.txt').read_text()
    version=re.search(r'set\(PROJECT_VER\s+"([^"]+)"\)',cmake).group(1)
    parser.add_argument('--firmware-version',default=version)
    parser.add_argument('--backend', type=Path, required=True)
    parser.add_argument('--host', default='192.168.0.22')
    parser.add_argument('--port', type=int, default=8884)
    parser.add_argument('--timeout-port', type=int)
    parser.add_argument('--timeout-fixture', action='store_true',
                        help='Hold a local listen backlog full for deterministic SYN timeout')
    parser.add_argument('--burst', type=int, default=0)
    parser.add_argument('--out', type=Path, default=Path('tests/out/physical.jsonl'))
    parser.add_argument('--serial-log', type=Path, help='Concurrent serial evidence for exact probe counts')
    args = parser.parse_args()
    cfg = env_file(args.backend / '.env')
    node = cfg['MQTT_TEST_NODE_ID']
    prefix = f'netguard/nodes/{node}/'
    args.out.parent.mkdir(parents=True, exist_ok=True)
    with ExitStack() as resources, args.out.open('w') as log:
        if args.timeout_fixture:
            assert args.timeout_port and args.timeout_port>1024
            listener=resources.enter_context(socket.socket())
            listener.setsockopt(socket.SOL_SOCKET,socket.SO_REUSEADDR,1)
            listener.bind((args.host,args.timeout_port));listener.listen(0)
            resources.enter_context(socket.create_connection((args.host,args.timeout_port)))
        def record(kind, **data):
            entry = dict(kind=kind, receivedAt=datetime.now(timezone.utc).isoformat(), **data)
            log.write(json.dumps(entry)+'\n'); log.flush()
            if kind == 'check': print(json.dumps(entry), flush=True)

        with Client(args.host, args.port, args.backend / cfg['MQTT_CA_PATH'],
                    cfg['MQTT_USERNAME'], cfg['MQTT_PASSWORD'], 'physical-suite-'+uuid.uuid4().hex[:8],
                    cert=args.backend / cfg['MQTT_CERT_PATH'], key=args.backend / cfg['MQTT_KEY_PATH']) as api:
            api.sock.settimeout(1)
            api.subscribe(prefix+'heartbeat'); api.subscribe(prefix+'telemetry')

            def receive(until):
                while time.monotonic() < until:
                    try: topic, payload = api.message()
                    except socket.timeout: continue
                    body = json.loads(payload)
                    record('message', topic=topic, body=body)
                    return topic, body
                raise TimeoutError('No matching physical message before deadline')

            beats = []
            until = time.monotonic()+20
            while len(beats) < 3:
                topic, body = receive(until)
                if topic.endswith('/heartbeat'):
                    assert body['nodeId'] == node and body['firmwareVersion'] == args.firmware_version, body
                    beats.append(time.monotonic())
            intervals = [b-a for a,b in zip(beats,beats[1:])]
            assert all(3 <= v <= 5.5 for v in intervals), intervals
            record('check', name='physical_heartbeat', intervals=intervals)
            login=urllib.request.Request(f'http://{args.host}:3000/api/v1/auth/login',
                json.dumps({'username':cfg['OPERATOR_USERNAME'],'password':cfg['OPERATOR_PASSWORD']}).encode(),
                headers={'Content-Type':'application/json'})
            with urllib.request.urlopen(login,timeout=5) as r:token=json.load(r)['access_token']
            node_request=urllib.request.Request(f'http://{args.host}:3000/api/v1/nodes/{node}',
                headers={'Authorization':'Bearer '+token})
            with urllib.request.urlopen(node_request,timeout=5) as r:
                registered = json.load(r)
            assert registered['firmwareVersion'] == args.firmware_version and registered['status'] == 'ACTIVE', registered
            record('check', name='physical_http_registration', node=registered)

            def command(port=8088, ports=None):
                c = dict(command='RUN_AUDIT',executionId=str(uuid.uuid4()),testCaseId=str(uuid.uuid4()),
                    auditId='physical-firmware-suite',nodeId=node,targetId='physical-lab-host',
                    targetIp=args.host,protocol='TCP',port=port,vector='CONNECTIVITY',
                    parameters={'timeoutMs':5000},timestamp=datetime.now(timezone.utc).isoformat(timespec='milliseconds').replace('+00:00','Z'))
                if ports is not None:
                    c['vector']='RECONNAISSANCE'; c['parameters']['ports']=ports
                return c

            def send(c):
                record('command', body=c); api.publish(prefix+'command',json.dumps(c))

            def finish(c, error=None):
                states=[]; seen=set(); until=time.monotonic()+20
                while True:
                    topic,b=receive(until)
                    if not topic.endswith('/telemetry') or b.get('executionId')!=c['executionId']: continue
                    key=json.dumps(b,sort_keys=True)
                    if key in seen:continue  # QoS1 legitimately re-delivers identical observations.
                    seen.add(key)
                    phase=b.get('executionStatus',b['status'])
                    states.append(phase)
                    if phase in ('COMPLETED','ERROR'):
                        if error:
                            assert states==['ERROR'] and b['errorCode']==error,(states,b)
                        else:
                            assert states==['RECEIVED','RUNNING','COMPLETED'],(states,b)
                            assert b['timestamp'].endswith('Z') and b['durationMs']>=0,b
                        record('check',name='execution',executionId=c['executionId'],states=states,result=b)
                        return b

            c=command();send(c);r=finish(c);assert r['observedResult']=='ALLOWED',r
            # Re-delivery must not generate any execution event or second probe.
            send(c);until=time.monotonic()+3
            while time.monotonic()<until:
                try:topic,b=receive(until)
                except TimeoutError:break
                if b.get('executionId')==c['executionId']:
                    assert b==r,('Duplicate changed an observation',b)
            if args.serial_log:
                probes=[line for line in args.serial_log.read_text(errors='replace').splitlines()
                        if 'NG_TCP:' in line and 'exec='+c['executionId']+' ' in line]
                assert len(probes)==1,probes
            record('check',name='duplicate_ignored',executionId=c['executionId'],
                   serialProbeCount=1 if args.serial_log else None)
            c=command(6553);send(c);r=finish(c);assert r['observedResult']=='BLOCKED',r
            c=command(ports=[8088,6553,8089,8090,8091,8092,8093,8094]);send(c);r=finish(c)
            assert len(r['ports'])==8 and r['ports'][0]['observedResult']=='ALLOWED',r
            c=command();c['padding']='x'*1200;assert 1024<len(json.dumps(c).encode())<=2048
            send(c);r=finish(c);assert r['observedResult']=='ALLOWED',r
            for kind,error in [('port','UNAUTHORIZED_TARGET'),('ip','UNAUTHORIZED_TARGET'),
                               ('empty','EXPLICIT_PORTS_REQUIRED'),('stale','STALE_COMMAND'),
                               ('version','INVALID_SCHEMA')]:
                c=command()
                if kind=='port':c['port']=80
                if kind=='ip':c['targetIp']='192.168.0.23'
                if kind=='empty':c['vector']='RECONNAISSANCE';c['parameters']['ports']=[]
                if kind=='stale':c['timestamp']=(datetime.now(timezone.utc)-timedelta(minutes=2)).isoformat(timespec='milliseconds').replace('+00:00','Z')
                if kind=='version':c['schemaVersion']='2.0'
                send(c);finish(c,error)
            if args.timeout_port:
                c=command(args.timeout_port);send(c);r=finish(c)
                assert r['ports'][0]['diagnostic']=='TIMEOUT' and r['observedResult']=='BLOCKED',r
                assert 450<=r['latencyMs']<=800,r
            if args.burst:
                assert args.timeout_port and 5<=args.burst<=20
                batch=[command(args.timeout_port) for _ in range(args.burst)]
                for c in batch:send(c)
                pending={c['executionId'] for c in batch};rejected=0;until=time.monotonic()+25
                while pending:
                    topic,b=receive(until)
                    if b.get('executionId') in pending and b.get('executionStatus',b.get('status')) in ('COMPLETED','ERROR'):
                        pending.remove(b['executionId'])
                        if b['status']=='ERROR':assert b['errorCode']=='COMMAND_QUEUE_FULL',b;rejected+=1
                assert rejected>0,'Burst did not exercise a full queue'
                record('check',name='bounded_queue',commands=len(batch),rejected=rejected)
            record('check',name='suite_complete',ok=True)


if __name__=='__main__': main()
