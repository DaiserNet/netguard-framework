#!/usr/bin/env node
// Tests the real controller/DTO/service and JWT strategy from an archived ref.
// No checkout, merge, Backend source edits, or persistent servers are performed.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const {execFileSync, execFile} = require('node:child_process');
const {promisify} = require('node:util');
const {createRequire} = require('node:module');
const run = promisify(execFile);
const repo = path.resolve(__dirname, '../../..');
const go = process.env.NG_EDGE_GO_BIN || 'go';
const ref = process.env.NG_EDGE_MAIN_REF || 'origin/main';
const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ng-edge10-main-'));
let app;
(async () => {
 try {
  const commit = execFileSync('git', ['rev-parse', `${ref}^{commit}`], {cwd:repo,encoding:'utf8'}).trim();
  const archive = path.join(directory,'main.tar');
  execFileSync('git',['archive','--output',archive,commit,'backend'],{cwd:repo});
  execFileSync('tar',['-xf',archive,'-C',directory]);
  const backend = path.join(directory,'backend');
  assert(fs.readFileSync(path.join(backend,'prisma/schema.prisma')).equals(fs.readFileSync(path.join(repo,'backend/prisma/schema.prisma'))),'Generate a matching Prisma client for the selected main schema first');
  fs.symlinkSync(path.join(repo,'backend/node_modules'),path.join(backend,'node_modules'),'dir');
  fs.cpSync(path.join(repo,'backend/src/generated'),path.join(backend,'src/generated'),{recursive:true});
  execFileSync(process.execPath,[path.join(backend,'node_modules/typescript/bin/tsc'),'--project','tsconfig.build.json','--incremental','false'],{cwd:backend,stdio:'pipe'});
  const load = createRequire(path.join(backend,'package.json'));
  load('reflect-metadata');
  const {Module, ValidationPipe} = load('@nestjs/common');
  const {NestFactory} = load('@nestjs/core');
  const {ConfigService} = load('@nestjs/config');
  const {JwtModule,JwtService} = load('@nestjs/jwt');
  const {PassportModule} = load('@nestjs/passport');
  const source = (p) => require(path.join(backend,'dist',p));
  const {PcapController} = source('modules/audits/evidence/pcap.controller.js');
  const {PcapService} = source('modules/audits/evidence/pcap.service.js');
  const {JwtStrategy} = source('modules/auth/strategies/jwt.strategy.js');
  const {JwtAuthGuard} = source('modules/auth/guards/jwt-auth.guard.js');
  const {AuthService} = source('modules/auth/auth.service.js');
  const {PrismaService} = source('shared/infrastructure/persistence/prisma.service.js');
  const key=path.join(directory,'server.key'),cert=path.join(directory,'server.crt');
  execFileSync('openssl',['req','-x509','-newkey','ec','-pkeyopt','ec_paramgen_curve:P-256','-nodes','-days','1','-subj','/CN=localhost','-addext','subjectAltName=IP:127.0.0.1','-keyout',key,'-out',cert],{stdio:'pipe'});
  const records=[];const executionId='11111111-1111-4111-8111-111111111111',nodeId='edge-test';
  const prisma={testExecution:{findUnique:async({where})=>where.executionId===executionId?{executionId,nodeId}:null},pcapEvidence:{
   findFirst:async({where})=>records.find(r=>r.executionId===where.executionId&&r.sha256Hash===where.sha256Hash)||null,
   create:async({data})=>{const record={...data,id:'44444444-4444-4444-8444-444444444444',createdAt:new Date()};records.push(record);return record;}
  }};
  const secret=crypto.randomBytes(32).toString('hex');
  class Fixture {}
  Module({imports:[PassportModule.register({defaultStrategy:'jwt'}),JwtModule.register({secret})],controllers:[PcapController],providers:[PcapService,JwtStrategy,JwtAuthGuard,
   {provide:ConfigService,useValue:{get:(name)=>name==='JWT_SECRET'?secret:name==='PCAP_STORAGE_DIR'?path.join(directory,'storage'):undefined}},
   {provide:AuthService,useValue:{validatePayload:async(p)=>p.sub==='operator-test'?{id:p.sub,username:'test'}:null}},
   {provide:PrismaService,useValue:prisma}]})(Fixture);
  app=await NestFactory.create(Fixture,{logger:false,httpsOptions:{key:fs.readFileSync(key),cert:fs.readFileSync(cert)}});
  app.setGlobalPrefix('api/v1');app.useGlobalPipes(new ValidationPipe({transform:true,whitelist:true,forbidNonWhitelisted:true}));
  await app.listen(0,'127.0.0.1');
  const jwt=app.get(JwtService).sign({sub:'operator-test'},{expiresIn:'5m'});
  const token=path.join(directory,'jwt');fs.writeFileSync(token,jwt,{mode:0o600});
  const port=app.getHttpServer().address().port;
  const result=await run(go,['test','-count=1','-run','^TestBackendMainHTTPSContract$','./internal/upload'],{cwd:path.join(repo,'firmware/edge'),timeout:90000,env:{...process.env,NG_EDGE_UPLOAD_TEST_URL:`https://127.0.0.1:${port}/api/v1/evidence/pcap`,NG_EDGE_UPLOAD_TEST_TOKEN_FILE:token,NG_EDGE_UPLOAD_TEST_CA_FILE:cert}});
  assert.match(result.stdout,/ok/);assert.equal(records.length,1);
  const stored=fs.readFileSync(records[0].storagePath);
  assert.equal(records[0].fileSizeBytes,stored.length);assert.equal(records[0].sha256Hash,crypto.createHash('sha256').update(stored).digest('hex'));
  assert.equal(records[0].nodeId,nodeId);assert.equal(records[0].executionId,executionId);assert.equal(records[0].status,'VERIFIED');
  if (process.env.NG_EDGE_TELEMETRY_TEST_FILE) {
   const payload = JSON.parse(fs.readFileSync(process.env.NG_EDGE_TELEMETRY_TEST_FILE,'utf8'));
   const {plainToInstance} = load('class-transformer');
   const {validate} = load('class-validator');
   const {TelemetryPayloadDto} = source('modules/audits/evidence/dto/telemetry-payload.dto.js');
   assert.equal((await validate(plainToInstance(TelemetryPayloadDto,payload),{whitelist:true,forbidNonWhitelisted:true})).length,0);
   const Ajv = load('ajv'), formats = load('ajv-formats');const ajv=new Ajv({strict:false});formats(ajv);
   const schema = JSON.parse(execFileSync('git',['show',`${commit}:contracts/telemetry/telemetry.schema.json`],{cwd:repo,encoding:'utf8'}));
   const check=ajv.compile(schema);assert(check(payload),JSON.stringify(check.errors));
   assert.equal(payload.metrics?.pcapEvidence,undefined);assert.equal(payload.LocalCapture,undefined);
   console.log('PASS: telemetria real valida contra DTO y JSON Schema de main, sin reclasificar TCP como PCAP.');
  }
  console.log(`PASS main ${commit}: cliente Go -> HTTPS/JWT -> DTO/controlador/servicio PCAP reales; hash/tamano/identidad/idempotencia, rechazos de hash/formato/tamano/metadatos y JWT invalido.`);
  console.log('Prisma y consulta de usuario usan fixtures; almacenamiento de archivo real, sin PostgreSQL.');
 } finally {if(app)await app.close();fs.rmSync(directory,{recursive:true,force:true});}
})().catch(e=>{console.error(e.message);if(e.stdout)console.error(e.stdout.toString());if(e.stderr)console.error(e.stderr.toString());process.exitCode=1;});
