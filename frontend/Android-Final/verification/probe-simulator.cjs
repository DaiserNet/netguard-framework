'use strict';
// QA only. The application never embeds an HTTP server or publishes MQTT messages.
const fs = require('node:fs');
const {createHash} = require('node:crypto');
const {once} = require('node:events');
const mqtt = require('mqtt');
if (process.env.NETGUARD_TEST_LAB !== '1') throw new Error('An isolated test laboratory is required.');
const base='http://backend:3000/api/v1';
const nodeId=process.env.MQTT_TEST_NODE_ID;
const targetId='android-contract-target';
let token,client,heartbeat;
async function request(route,body){
  const response=await fetch(base+route,{method:body?'POST':'GET',headers:{...(token?{Authorization:`Bearer ${token}`} : {}),...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(10000)});
  if(!response.ok)throw new Error(`${route}: HTTP ${response.status}`);return response.json();
}
async function waitStatus(id,status){
  for(let i=0;i<60;i++){const value=await request('/audits/executions/'+id);if(value.status===status)return;await new Promise(resolve=>setTimeout(resolve,100));}
  throw new Error('Timed out waiting for '+status);
}
function publish(suffix,payload){return client.publishAsync(`netguard/nodes/${nodeId}/${suffix}`,JSON.stringify(payload),{qos:1,retain:false});}
async function command(value){
  const id=value.executionId;
  for(const status of ['RECEIVED','RUNNING']){await publish('result',{executionId:id,nodeId,vector:value.vector,status,timestamp:new Date().toISOString()});await waitStatus(id,status);}
  let file;
  if(value.vector==='PCAP'){
    const bytes=Buffer.alloc(24);bytes.set([0xd4,0xc3,0xb2,0xa1,2,0,4,0]);bytes.writeUInt32LE(65535,16);bytes.writeUInt32LE(1,20);
    const hash=createHash('sha256').update(bytes).digest('hex');
    const form=new FormData();form.append('file',new Blob([bytes],{type:'application/vnd.tcpdump.pcap'}),'android-qa.pcap');form.append('executionId',id);form.append('nodeId',nodeId);form.append('sha256Hash',hash);
    const uploaded=await fetch(base+'/evidence/pcap',{method:'POST',headers:{Authorization:`Bearer ${token}`},body:form});if(!uploaded.ok)throw new Error('PCAP upload HTTP '+uploaded.status);file=await uploaded.json();
  }
  const metrics=value.vector==='DNS_CHECK'?{dnsDetails:{queryDomain:'netguard.lab',queryType:'A',responseCode:'NOERROR',resolvedIps:['10.89.0.53']}}:value.vector==='TLS_CHECK'?{tlsDetails:{hostname:'netguard.lab',tlsVersion:'TLSv1.3'}}:value.vector==='PCAP'?{pcapEvidence:{evidenceId:file.id}}:{portObservations:[{port:443,status:'OPEN',observedResult:'ALLOWED',durationMs:8}]};
  await publish('telemetry',{executionId:id,nodeId,targetId,vector:value.vector,timestamp:new Date().toISOString(),status:'SUCCESS',observedResult:'ALLOWED',durationMs:8,diagnostic:'ANDROID_QA_SIMULATOR',metrics});
  await waitStatus(id,'COMPLETED');console.log('PASS: Android command '+value.vector+' completed through MQTT');
}
async function main(){
  const login=await request('/auth/login',{username:'smoke-bootstrap',password:process.env.NETGUARD_SMOKE_OPERATOR_PASSWORD});token=login.access_token;
  await request('/topology/segments',{id:'android-contract-lab',name:'Android contract lab',cidr:'10.89.0.0/24'});
  await request('/topology/assets',{id:targetId,name:'Android QA target',type:'SERVER',ip:'10.89.0.53',segmentId:'android-contract-lab'});
  await request('/nodes/register',{nodeId,nodeType:'ORANGE_PI',firmwareVersion:'android-contract-simulator',ipAddress:'10.89.0.2',logicalSegment:'android-contract-lab'});
  const cert='/test-context/certs/';
  client=mqtt.connect(process.env.MQTT_URL,{username:nodeId,password:process.env.MQTT_TEST_PASSWORD,clientId:nodeId+'-android-qa',ca:fs.readFileSync(cert+'ca.crt'),cert:fs.readFileSync(cert+'test-node.crt'),key:fs.readFileSync(cert+'test-node.key'),rejectUnauthorized:true,reconnectPeriod:0});
  client.on('error',error=>console.error('MQTT: '+error.message));await once(client,'connect');
  await client.subscribeAsync(`netguard/nodes/${nodeId}/command`,{qos:1});
  let queue=Promise.resolve();client.on('message',(_topic,payload)=>{queue=queue.then(()=>command(JSON.parse(payload.toString()))).catch(error=>{console.error(error.message);process.exitCode=1;});});
  const beat=()=>publish('heartbeat',{nodeId,status:'ACTIVE',timestamp:new Date().toISOString()});await beat();heartbeat=setInterval(()=>void beat().catch(()=>{}),5000);
  console.log('READY: isolated Android MQTT laboratory');
}
main().catch(error=>{console.error(error.message);process.exitCode=1;clearInterval(heartbeat);client?.end(true);});
process.on('SIGTERM',()=>{clearInterval(heartbeat);client?.end(true);process.exit(0);});
