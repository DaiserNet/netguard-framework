import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
const base=new URL('../ng-edge/v1/',import.meta.url);
const json=name=>JSON.parse(readFileSync(new URL(name,base),'utf8'));
const ajv=new Ajv2020({allErrors:true,strict:true,strictRequired:false,strictTypes:false});addFormats(ajv);
const validators={};
for(const name of ['registration','heartbeat','create-test','command','execution','evidence','manifest','event']){
 const validate=ajv.compile(json(name+'.schema.json'));validators[name]=validate;
 test(`${name}: ejemplo válido`,()=>assert.equal(validate(json(`examples/${name}.valid.json`)),true,JSON.stringify(validate.errors)));
 test(`${name}: ejemplo incompatible`,()=>assert.equal(validate(json(`examples/${name}.invalid.json`)),false));
}
const fixture=json('demo.json');
for(const scenario of fixture.scenarios)test(`resultado compartido ${scenario.key}`,()=>assert.equal(validators.execution(scenario.execution),true,JSON.stringify(validators.execution.errors)));
test('el registro ESP32 anterior no se modifica: ejemplo heartbeat sin versión sigue permitido',()=>assert.equal(validators.heartbeat({nodeId:'esp32-01',status:'ACTIVE',timestamp:'2026-11-16T12:00:00Z'}),true));
test('vectores desconocidos y versiones incompatibles se rechazan',()=>{const v=json('examples/registration.valid.json');v.capabilities=['SHELL'];assert.equal(validators.registration(v),false);v.capabilities=[];v.contractVersion='2.0.0';assert.equal(validators.registration(v),false);});
test('DNS requiere consulta y expectativa explícitas',()=>{const v=json('examples/create-test.valid.json');v.vector='DNS_CHECK';assert.equal(validators['create-test'](v),false);});
test('no se acepta COMPLETED sin evaluación ni SENT con evaluación',()=>{const v=structuredClone(fixture.scenarios[0].execution);v.verdict=null;assert.equal(validators.execution(v),false);v.status='SENT';v.verdict='PASS';assert.equal(validators.execution(v),false);});
test('puertos y duración fuera de límites',()=>{const v=json('examples/create-test.valid.json');v.parameters.ports=[65536];assert.equal(validators['create-test'](v),false);v.parameters.ports=[80];v.parameters.durationMs=999;assert.equal(validators['create-test'](v),false);});
test('PCAP de ejemplo es un encabezado vacío y su hash coincide',()=>{const bytes=readFileSync(new URL('example-empty.pcap',base));const p=fixture.scenarios.find(s=>s.key==='pcap').execution.evidence[0];assert.equal(bytes.length,24);assert.equal(createHash('sha256').update(bytes).digest('hex'),p.sha256);});
test('clientes usan las mismas fixtures y bytes sin desviación',()=>{for(const folder of ['../../frontend/public/edge-demo/','../../frontend/Android-Final/app/src/main/assets/edge-demo/'])for(const file of ['demo.json','example-empty.pcap'])assert.deepEqual(readFileSync(new URL(folder+file,import.meta.url)),readFileSync(new URL(file,base)));});
test('comando propuesto tiene caducidad posterior a emisión',()=>{const v=json('examples/command.valid.json');assert.ok(Date.parse(v.expiresAt)>Date.parse(v.issuedAt));});
