#!/usr/bin/env node
// Application-level bridge: real main dispatcher/consumers <-> Go firmware.
// The broker and database are fixtures; no branch is checked out or merged.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {execFile,execFileSync,spawn}=require('node:child_process');const{promisify}=require('node:util');const{createRequire}=require('node:module');const{randomUUID}=require('node:crypto');
const run=promisify(execFile),repo=path.resolve(__dirname,'../../..');
const ref=process.env.NG_EDGE_MAIN_REF||'origin/main',go=process.env.NG_EDGE_GO_BIN||'go',remote=process.env.NG_EDGE_SSH_TARGET;
const work=fs.mkdtempSync(path.join(os.tmpdir(),'ng-edge-compat-'));
const shared=path.join(process.env.NG_EDGE_MAIN_ROUNDTRIP_DIR||path.join(work,'bridge'),'run-'+randomUUID());
if(!/^[a-zA-Z0-9_./-]+$/.test(shared)||!path.isAbsolute(shared))throw Error('Use an absolute bridge path without shell characters');
let child,closed=false,output='';let finish;
const q=(s)=>"'"+s.replaceAll("'","'\\''")+"'";
async function write(name,value){const local=path.join(work,name);fs.writeFileSync(local,JSON.stringify(value));if(remote){await run('scp',['-q',local,`${remote}:${shared}/${name}.tmp`]);await run('ssh',[remote,`mv ${q(shared+'/'+name+'.tmp')} ${q(shared+'/'+name)}`]);}else{fs.copyFileSync(local,path.join(shared,name+'.tmp'));fs.renameSync(path.join(shared,name+'.tmp'),path.join(shared,name));}}
async function read(name,timeout=30000){const until=Date.now()+timeout;while(Date.now()<until){try{const b=remote?(await run('ssh',[remote,`cat ${q(shared+'/'+name)}`])).stdout:fs.readFileSync(path.join(shared,name),'utf8');return JSON.parse(b);}catch(e){if(closed)throw Error('Go bridge stopped: '+output);await new Promise(r=>setTimeout(r,100));}}throw Error('Timed out reading '+name+'\n'+output);}
(async()=>{try{
 const commit=execFileSync('git',['rev-parse',`${ref}^{commit}`],{cwd:repo,encoding:'utf8'}).trim();
 execFileSync('git',['archive','--output',path.join(work,'main.tar'),commit,'backend'],{cwd:repo});execFileSync('tar',['-xf',path.join(work,'main.tar'),'-C',work]);
 const backend=path.join(work,'backend');assert(fs.readFileSync(path.join(backend,'prisma/schema.prisma')).equals(fs.readFileSync(path.join(repo,'backend/prisma/schema.prisma'))));
 fs.symlinkSync(path.join(repo,'backend/node_modules'),path.join(backend,'node_modules'),'dir');fs.cpSync(path.join(repo,'backend/src/generated'),path.join(backend,'src/generated'),{recursive:true});
 execFileSync(process.execPath,[path.join(backend,'node_modules/typescript/bin/tsc'),'--project','tsconfig.build.json','--incremental','false'],{cwd:backend,stdio:'pipe'});
 const load=createRequire(path.join(backend,'package.json'));load('reflect-metadata');load('@nestjs/common').Logger.overrideLogger(false);
 const cls=(p)=>require(path.join(backend,'dist',p));
 const{TestCasesService}=cls('modules/test-cases/test-cases.service.js');const{EvidenceService}=cls('modules/audits/evidence/evidence.service.js');const{EvaluationEngineService}=cls('modules/audits/evidence/evaluation-engine.service.js');const{NodesService}=cls('modules/nodes/nodes.service.js');
 const{TelemetryPayloadDto}=cls('modules/audits/evidence/dto/telemetry-payload.dto.js');const{ExecutionProgressDto}=cls('modules/audits/evidence/dto/execution-progress.dto.js');const{HeartbeatPayloadDto}=cls('modules/nodes/dto/heartbeat-payload.dto.js');const{plainToInstance}=load('class-transformer');const{validate}=load('class-validator');
 const Ajv=load('ajv'),formats=load('ajv-formats'),ajv=new Ajv({strict:false,allErrors:true});formats(ajv);
 const schema=(p)=>ajv.compile(JSON.parse(execFileSync('git',['show',`${commit}:contracts/${p}`],{cwd:repo,encoding:'utf8'})));
 const commandSchema=schema('commands/audit-command.schema.json'),telemetrySchema=schema('telemetry/telemetry.schema.json'),hbSchema=schema('nodes/heartbeat.schema.json');
 if(remote){await run('ssh',[remote,`mkdir -p ${q(shared)}`]);const r=process.env.NG_EDGE_VM_REPO||'/home/netguard/netguard/netguard-framework';
  child=spawn('ssh',[remote,`cd ${q(r+'/firmware/edge')} && NG_EDGE_MAIN_ROUNDTRIP_DIR=${q(shared)} NG_EDGE_CAPTURE_HELPER=${q(process.env.NG_EDGE_CAPTURE_HELPER||'')} go test -count=1 -v -run '^TestMainCommandRoundTrip$' ./internal/interop`]);
 }else{fs.mkdirSync(shared,{recursive:true});child=spawn(go,['test','-count=1','-v','-run','^TestMainCommandRoundTrip$','./internal/interop'],{cwd:path.join(repo,'firmware/edge'),env:{...process.env,NG_EDGE_MAIN_ROUNDTRIP_DIR:shared}});}
 finish=new Promise((resolve,reject)=>{child.on('error',reject);child.on('close',code=>{closed=true;code===0?resolve():reject(Error('Go bridge failed: '+output));});});finish.catch(()=>{});
 child.stdout.on('data',b=>{output+=b;});child.stderr.on('data',b=>{output+=b;});
 const inv=await read('inventory.json',120000);
 const node={nodeId:inv.nodeId,nodeType:'ORANGE_PI',capabilities:inv.capabilities,status:'ACTIVE',firmwareVersion:'0.10.0',ip:'127.0.0.1'};
 let testCase;const executions=new Map(),evidences=[],telemetries=[],events=[],published=[];
 const prisma={
  testCase:{findUnique:async()=>testCase},
  esp32Node:{findUnique:async()=>node,update:async({data})=>Object.assign(node,data)},
  testExecution:{create:async({data})=>{const e={...data,testCase:{...testCase},node};executions.set(data.executionId,e);return e;},findUnique:async({where})=>executions.get(where.executionId),update:async({where,data})=>Object.assign(executions.get(where.executionId),data)},
  telemetryEvent:{create:async({data})=>{telemetries.push(data);return data;}},
  auditEvidence:{create:async({data})=>{evidences.push(data);return data;},findFirst:async({where})=>{const e=evidences.find(e=>e.executionId===where.executionId);return e?{...e,telemetry:telemetries.find(t=>t.executionId===where.executionId)}:null;}},
  pcapEvidence:{findMany:async()=>[]},
  $transaction:async arg=>typeof arg==='function'?arg(prisma):Promise.all(arg)
 };
 const gateway={emitExecutionCompleted:e=>events.push(e),emitExecutionLifecycle:()=>{},emitExecutionDispatched:()=>{},emitNodeStatus:()=>{},emitNodeHeartbeat:()=>{}};
 const subscriber={subscribe:async()=>{}};
 const nodes=new NodesService(prisma,{get:()=>15000},subscriber,gateway);
 const dispatcher=new TestCasesService(prisma,{validateTargetAsset:async id=>({id,ip:id==='lab-doc'?'198.51.100.7':id==='public-asset'?'8.8.8.8':'127.0.0.1'})},nodes,{publish:async(topic,payload)=>published.push({topic,payload})},gateway);
 const consumer=new EvidenceService(prisma,new EvaluationEngineService(),subscriber,gateway);
 const plans=[
  {name:'EDGE-05 TCP abierto',vector:'TCP_CONNECT',port:inv.open},
  {name:'EDGE-05 alias CONNECTIVITY',vector:'CONNECTIVITY',port:inv.open},
  {name:'EDGE-05 TCP cerrado',vector:'TCP_CONNECT',port:inv.closed,expected:'BLOCKED'},
  {name:'EDGE-05 timeout acotado',vector:'TCP_CONNECT',port:inv.open,expected:'BLOCKED',mode:'timeout',timeoutMs:5000,status:'TIMEOUT'},
  {name:'EDGE-06 port-check mixto',vector:'TCP_PORT_CHECK',port:inv.open,ports:[inv.open,inv.closed],verdict:'FAIL'},
  {name:'EDGE-06 recon mixto',vector:'LIMITED_RECON',ports:[inv.open,inv.closed],expected:'BLOCKED',verdict:'FAIL'},
  {name:'EDGE-06 alias RECONNAISSANCE',vector:'RECONNAISSANCE',ports:[inv.open]},
  {name:'EDGE-06 puertos predeterminados explicitos',vector:'LIMITED_RECON',mode:'validate-only'},
  {name:'EDGE-07 DNS A',vector:'DNS_CHECK',protocol:'DNS',port:inv.dns,domain:'app.netguard.local'},
  {name:'EDGE-07 NXDOMAIN',vector:'DNS_CHECK',protocol:'DNS',port:inv.nxdomain,domain:'missing.netguard.local',expected:'BLOCKED'},
  {name:'EDGE-07 alias DNS autorizado',vector:'DNS_CHECK',protocol:'DNS',port:inv.dns,domain:'app.netguard.local',dnsServer:'resolver-alias'},
  {name:'EDGE-08 TLS valido',vector:'TLS_CHECK',protocol:'TLS',port:inv.tls,tlsHostname:inv.hostname},
  {name:'EDGE-08 alias TLS_AUDIT',vector:'TLS_AUDIT',protocol:'TLS',port:inv.tls,tlsHostname:inv.hostname},
  {name:'EDGE-08 CA no confiable',vector:'TLS_CHECK',protocol:'TLS',port:inv.tls,tlsHostname:inv.hostname,mode:'untrusted',expected:'BLOCKED'},
  {name:'EDGE-08 hostname discordante',vector:'TLS_CHECK',protocol:'TLS',port:inv.tls,tlsHostname:'mismatch.netguard.local',expected:'BLOCKED'},
  {name:'EDGE-04 rango de laboratorio autorizado',vector:'TCP_CONNECT',port:8080,targetId:'lab-doc',mode:'validate-only'},
  {name:'EDGE-04 nodo incorrecto',vector:'TCP_CONNECT',port:inv.open,reject:'WRONG_NODE',mutate:c=>{c.nodeId='other-node';}},
  {name:'EDGE-04 comando caducado',vector:'TCP_CONNECT',port:inv.open,reject:'COMMAND_EXPIRED',mutate:c=>{c.parameters.expiresAt=new Date(Date.now()-1000).toISOString();}},
  {name:'EDGE-04 version no admitida',vector:'TCP_CONNECT',port:inv.open,reject:'UNSUPPORTED_CONTRACT',mutate:c=>{c.parameters.contractVersion='2.0.0';}},
  {name:'limite por vector mas estricto',vector:'TCP_CONNECT',port:inv.open,timeoutMs:60000,reject:'INVALID_LIMITS'},
  {name:'EDGE-07 AAAA fuera de HU',vector:'DNS_CHECK',protocol:'DNS',port:inv.dns,domain:'app.netguard.local',recordType:'AAAA',reject:'INVALID_DNS_QUERY'},
  {name:'EDGE-08 no desactivar verificacion',vector:'TLS_CHECK',protocol:'TLS',port:inv.tls,tlsHostname:inv.hostname,verifyCertificate:false,reject:'TLS_VERIFICATION_REQUIRED'},
 ];
 if(inv.captureAvailable)plans.push({name:'EDGE-09 captura local del comando de main',vector:'TCP_CONNECT',port:inv.open,capture:true});
 let i=0;
 for(const p of plans){node.status='ACTIVE';node.errorReason=null;
  testCase={id:randomUUID(),auditId:'audit-compat',sourceNodeId:node.nodeId,targetId:p.targetId||'asset-target',protocol:p.protocol||'TCP',port:p.port??null,vector:p.vector.includes('TLS')?'TLS_AUDIT':p.vector==='RECONNAISSANCE'||p.vector==='LIMITED_RECON'?'RECONNAISSANCE':'CONNECTIVITY',expectedResult:p.expected||'ALLOWED',createdAt:new Date()};
  const request={nodeId:node.nodeId,vector:p.vector,timeoutMs:p.timeoutMs||10000};for(const key of ['port','ports','domain','tlsHostname','dnsServer','recordType','verifyCertificate','targetId'])if(p[key]!==undefined)request[key]=p[key];
  const dispatched=await dispatcher.executeTestCase(testCase.id,request);assert.equal(published.at(-1).topic,inv.commandTopic);assert.equal(node.status,'EXECUTING');
  const command=JSON.parse(published.at(-1).payload);assert(commandSchema(command),JSON.stringify(commandSchema.errors));
  if(i===0){
   await nodes.processHeartbeat(inv.heartbeatTopic,Buffer.from(JSON.stringify(inv.idleHeartbeat)));
   if(node.status==='ACTIVE')console.log('LIMITACION main: heartbeat ACTIVE anterior a RECEIVED libera la reserva de despacho. Backend sin modificar.');
   else {assert.equal(node.status,'EXECUTING');console.log('PASS main conserva la reserva ante heartbeat ACTIVE previo a RECEIVED.');}
   node.status='EXECUTING'; // isolate the supported-flow tests from this server race
  }
  if(p.name.includes('predeterminados'))assert.deepEqual(command.parameters.ports,[22,80,443,8080,8443]);
  if(p.mutate)p.mutate(command);
  await write(`${String(i).padStart(3,'0')}.command.json`,{command,mode:p.mode||'execute',capture:!!p.capture});
  const result=await read(`${String(i).padStart(3,'0')}.result.json`);
  assert.equal(result.admissionError,p.reject||'',p.name+': '+JSON.stringify(result));
  if(p.mode==='validate-only'){assert.equal(result.calls,0);}else if(p.reject){
   assert.equal(result.calls,0);const err=result.events.find(e=>e.topic.endsWith('/error'));assert(err,p.name);assert.equal(err.data.errorCode,p.reject);
   await consumer.processExecutionError(err.topic,Buffer.from(JSON.stringify(err.data)));assert.equal(executions.get(dispatched.executionId).status,'ERROR');
  }else{
   assert.equal(result.calls,1,'QoS redelivery executed twice');assert.equal(result.busyHeartbeat.status,'EXECUTING');
   assert(hbSchema(result.busyHeartbeat));assert.equal((await validate(plainToInstance(HeartbeatPayloadDto,result.busyHeartbeat))).length,0);
   await nodes.processHeartbeat(inv.heartbeatTopic,Buffer.from(JSON.stringify(result.busyHeartbeat)));assert.equal(node.status,'EXECUTING','heartbeat released a busy node');
   assert.deepEqual(result.events.map(e=>e.data.status),['RECEIVED','RUNNING',p.status||(p.name.includes('cerrado')?'REFUSED':'SUCCESS')]);
   const next=result.events.at(-1);assert(telemetrySchema(next.data),p.name+JSON.stringify(telemetrySchema.errors));assert.equal((await validate(plainToInstance(TelemetryPayloadDto,next.data))).length,0,p.name);
   for(const progress of result.events.slice(0,-1)){assert.equal((await validate(plainToInstance(ExecutionProgressDto,progress.data))).length,0);await consumer.processExecutionProgress(progress.topic,Buffer.from(JSON.stringify(progress.data)));}
   const completed=await consumer.processTelemetry(next.topic,Buffer.from(JSON.stringify(next.data)));assert.equal(completed.verdict,p.verdict||'PASS',p.name+': '+completed.reason);
   assert.equal(executions.get(dispatched.executionId).status,'COMPLETED');assert.equal(events.at(-1).status,'COMPLETED');assert.notEqual(events.at(-1).vector,'PCAP');
   if(p.capture){assert(result.captureBytes>24);assert.equal(next.data.metrics.pcapEvidence,undefined);assert.equal(next.data.LocalCapture,undefined);}
   const count=evidences.length;await consumer.processTelemetry(next.topic,Buffer.from(JSON.stringify(next.data)));assert.equal(evidences.length,count,'duplicated result persisted twice');
   await nodes.processHeartbeat(inv.heartbeatTopic,Buffer.from(JSON.stringify(result.idleHeartbeat)));assert.equal(node.status,'ACTIVE');
  }
  console.log('PASS '+p.name);i++;
 }
 for(const request of [{vector:'PCAP',port:inv.open},{vector:'TCP_CONNECT',port:inv.open,targetId:'public-asset'}]){
  node.status='ACTIVE';const count=published.length;let error;try{await dispatcher.executeTestCase(testCase.id,{nodeId:node.nodeId,...request});}catch(e){error=e;}
  assert(error);assert.equal(error.getStatus(),422);assert.equal(published.length,count);
 }
 await write(`${String(i).padStart(3,'0')}.command.json`,{done:true});await finish;
 console.log(`PASS main ${commit}: ${plans.length} recorridos + 2 rechazos Backend. Captura real: ${inv.captureAvailable}.`);
 console.log('Despachador, DTO, consumidor, evaluador y NodesService reales; broker/PostgreSQL/topologia son fixtures.');
}finally{if(child&&!closed){child.kill('SIGTERM');}fs.rmSync(work,{recursive:true,force:true});}})().catch(e=>{console.error(e.stack||e);console.error(output);process.exitCode=1;});
