"""Dispatch a real backend case and distinguish firmware observations from ingestion.

Uses a disposable review database. Never writes a result into the backend or
substitutes an MQTT observer for its missing telemetry consumer.
"""
import argparse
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
    p.add_argument('--host',default='192.168.0.22')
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
        code,_=api('POST','/topology/segments',dict(id=segment,name=segment,cidr='192.168.0.0/24'))
        assert code in (201,409)
        target='fw-host-'+suffix
        code,_=api('POST','/topology/assets',dict(id=target,name=target,type='SERVER',ip=a.host,segmentId=segment));assert code==201
        code,_=api('POST','/topology/assets',dict(id='fw-public-'+suffix,name='public-'+suffix,type='SERVER',ip='8.8.8.8',segmentId=segment));assert code==422
        code,topology=api('GET','/topology');assert code==200 and any(n.get('resourceId')==node for n in topology['nodes'])
        case=dict(auditId='physical-backend-'+suffix,sourceNodeId=node,targetId=target,protocol='TCP',
            port=8088,vector=a.vector,expectedResult='ALLOWED')
        code,_=api('POST','/test-cases',case,auth=False);assert code==401
        code,c=api('POST','/test-cases',case);assert code==201
        with Client(a.host,8884,a.backend/cfg['MQTT_CA_PATH'],cfg['MQTT_USERNAME'],cfg['MQTT_PASSWORD'],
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
                if b['status'] in ('COMPLETED','ERROR'):break
            if a.vector=='CONNECTIVITY':assert states==['RECEIVED','RUNNING','COMPLETED'],states
            else:assert states==['ERROR'] and b['errorCode']=='EXPLICIT_PORTS_REQUIRED',(states,b)
        code,e=api('GET','/test-cases/executions/'+execution['executionId'],auth=False);assert code==200
        code,n=api('GET','/nodes/'+node);assert code==200
        api('GET','/audits');api('GET','/realtime')
        record('comparison',firmwareStates=states,persistedExecutionStatus=e['status'],
            persistedEvaluation=e.get('evaluation'),persistedNodeStatus=n['status'],
            missingTelemetryConsumer=e['status']=='SENT',unauthenticatedExecutionRead=True)


if __name__=='__main__':main()
