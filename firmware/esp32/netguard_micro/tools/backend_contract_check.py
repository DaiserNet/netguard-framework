"""Dispatch a real backend case and distinguish firmware observations from ingestion.

Uses a disposable review database. Never writes a result into the backend or
substitutes an MQTT observation for a persisted backend result.
"""
import argparse
import ipaddress
from datetime import datetime, timezone
import json
from pathlib import Path
import socket
import time
import urllib.error
import urllib.request
import uuid
from lab_check import env_file
from mqtt5_wire import Client


def main():
    p=argparse.ArgumentParser()
    p.add_argument('--backend',type=Path,required=True)
    p.add_argument('--host',default='192.168.50.252')
    p.add_argument('--mqtt-port',type=int,default=8885)
    p.add_argument('--target-port',type=int,default=8088)
    p.add_argument('--expected',choices=['ALLOWED','BLOCKED','UNREACHABLE'],default='ALLOWED')
    p.add_argument('--observed',choices=['ALLOWED','BLOCKED','UNREACHABLE'],
                   help='Expected physical observation, when testing a policy mismatch')
    p.add_argument('--vector',choices=['CONNECTIVITY','RECONNAISSANCE'],default='CONNECTIVITY')
    p.add_argument('--out',type=Path,default=Path('tests/out/backend-contract.jsonl'))
    a=p.parse_args();cfg=env_file(a.backend/'.env');node=cfg['MQTT_TEST_NODE_ID'];token=None
    a.out.parent.mkdir(parents=True,exist_ok=True)
    with a.out.open('w') as log:
        def record(name,**data):
            r=dict(name=name,at=datetime.now(timezone.utc).isoformat(),**data)
            log.write(json.dumps(r)+'\n');log.flush();print(json.dumps(r),flush=True)
        def api(method,path,body=None,auth=True,emit=True):
            h={'Content-Type':'application/json'}
            if auth and token:h['Authorization']='Bearer '+token
            q=urllib.request.Request(f'http://{a.host}:3000/api/v1'+path,
                json.dumps(body).encode() if body is not None else None,headers=h,method=method)
            try:
                with urllib.request.urlopen(q,timeout=8) as r:code=r.status;data=json.load(r)
            except urllib.error.HTTPError as e:code=e.code;data=json.load(e)
            if emit:record('http',method=method,path=path,httpStatus=code,body=data)
            return code,data
        code,b=api('POST','/auth/login',{'username':cfg['OPERATOR_USERNAME'],
            'password':cfg['OPERATOR_PASSWORD']},emit=False)
        assert code==200;token=b['access_token'];record('login',httpStatus=code)
        segment='firmware-physical-lab';suffix=uuid.uuid4().hex[:8]
        cidr=str(ipaddress.ip_network(a.host+'/24',strict=False))
        segment+='-'+cidr.split('/')[0].replace('.','-')
        code,_=api('POST','/topology/segments',dict(id=segment,name=segment,cidr=cidr))
        assert code in (201,409)
        target='fw-host-'+suffix
        code,_=api('POST','/topology/assets',dict(id=target,name=target,type='SERVER',ip=a.host,segmentId=segment));assert code==201
        code,_=api('POST','/topology/assets',dict(id='fw-public-'+suffix,name='public-'+suffix,type='SERVER',ip='8.8.8.8',segmentId=segment));assert code==422
        code,topology=api('GET','/topology');assert code==200 and any(n.get('resourceId')==node for n in topology['nodes'])
        case=dict(auditId='physical-backend-'+suffix,sourceNodeId=node,targetId=target,protocol='TCP',
            port=a.target_port,vector=a.vector,expectedResult=a.expected)
        code,_=api('POST','/test-cases',case,auth=False);assert code==401
        code,c=api('POST','/test-cases',case);assert code==201
        with Client(a.host,a.mqtt_port,a.backend/cfg['MQTT_CA_PATH'],cfg['MQTT_USERNAME'],cfg['MQTT_PASSWORD'],
                    'contract-check-'+suffix,cert=a.backend/cfg['MQTT_CERT_PATH'],key=a.backend/cfg['MQTT_KEY_PATH']) as m:
            m.subscribe(f'netguard/nodes/{node}/telemetry');m.sock.settimeout(1)
            code,execution=api('POST','/test-cases/'+c['id']+'/execute',{});assert code==201
            states=[];seen=set();until=time.monotonic()+20
            while time.monotonic()<until:
                try:topic,raw=m.message()
                except socket.timeout:continue
                b=json.loads(raw)
                if b.get('executionId')!=execution['executionId']:continue
                key=json.dumps(b,sort_keys=True)
                if key in seen:continue
                seen.add(key)
                record('physical_telemetry',topic=topic,body=b);states.append(b['status'])
                if b['status'] in ('SUCCESS','TIMEOUT','REFUSED','UNREACHABLE','ERROR'):break
            if a.vector=='CONNECTIVITY':
                assert len(states)==3 and states[:2]==['RECEIVED','RUNNING'] and states[-1] in ('SUCCESS','TIMEOUT','REFUSED','UNREACHABLE'),states
                assert b['observedResult']==(a.observed or a.expected),b
                assert isinstance(b['durationMs'],int),b
            else:assert states==['ERROR'] and b['errorCode']=='EXPLICIT_PORTS_REQUIRED',(states,b)
        for attempt in range(20):
            code,e=api('GET','/test-cases/executions/'+execution['executionId'],emit=False);assert code==200
            if e['status'] in ('COMPLETED','ERROR'):break
            time.sleep(.25)
        record('persisted_execution',body=e)
        expected_status='COMPLETED' if a.vector=='CONNECTIVITY' else 'ERROR'
        assert e['status']==expected_status,e
        verdict=('PASS' if (a.observed or a.expected)==a.expected else 'FAIL') if a.vector=='CONNECTIVITY' else 'ERROR'
        assert e.get('evaluation')==verdict,e
        code,n=api('GET','/nodes/'+node);assert code==200
        record('comparison',firmwareStates=states,persistedExecutionStatus=e['status'],
            persistedEvaluation=e.get('evaluation'),persistedNodeStatus=n['status'],
            ingestionVerified=True)
        assert n['status']=='ACTIVE',n
        api('GET','/audits')


if __name__=='__main__':main()
