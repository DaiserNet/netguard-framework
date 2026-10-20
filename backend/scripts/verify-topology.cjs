// HU-006: reuse the existing isolated PostgreSQL schema integration pattern.
require('reflect-metadata');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { Client } = require('pg');
const { PrismaPg } = require('@prisma/adapter-pg');
const { Module, ValidationPipe } = require('@nestjs/common');
const { NestFactory } = require('@nestjs/core');
const { PrismaClient } = require('../dist/generated/prisma/client');
const { PrismaNodeRepository } = require('../dist/modules/nodes/infrastructure/persistence/prisma-node.repository');
const { PrismaSegmentRepository } = require('../dist/modules/topology/infrastructure/persistence/prisma-segment.repository');
const { PrismaAssetRepository } = require('../dist/modules/topology/infrastructure/persistence/prisma-asset.repository');
const { PrismaEdgeRepository } = require('../dist/modules/topology/infrastructure/persistence/prisma-edge.repository');
const { GetTopologyUseCase } = require('../dist/modules/topology/application/get-topology.use-case');
const { ConfigureTopologyUseCase } = require('../dist/modules/topology/application/configure-topology.use-case');
const { TopologyController } = require('../dist/modules/topology/infrastructure/http/topology.controller');
const { PrismaAuditEvidenceRepository } = require('../dist/modules/audits/infrastructure/persistence/prisma-audit-evidence.repository');
require('dotenv').config({ path: path.resolve(__dirname, '../.env'), quiet: true });
let phase = 'connect';

async function run() {
  const schema = 'hu006_probe_' + randomUUID().replaceAll('-', '');
  assert.match(schema, /^hu006_probe_[a-f0-9]{32}$/);
  const sql = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000 });
  let prisma, app, created = false;
  try {
    await sql.connect();
    await sql.query('CREATE SCHEMA "' + schema + '"');
    created = true;
    await sql.query('SET search_path TO "' + schema + '"');
    phase = 'migrations';
    const migrations = path.resolve(__dirname, '../prisma/migrations');
    for (const name of fs.readdirSync(migrations).filter(n => /^\d/.test(n)).sort()) {
      await sql.query(fs.readFileSync(path.join(migrations, name, 'migration.sql'), 'utf8'));
    }
    const url = new URL(process.env.DATABASE_URL);
    url.searchParams.set('options', '-c search_path=' + schema);
    prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url.toString() }, { schema }) });
    const segments = new PrismaSegmentRepository(prisma);
    const assets = new PrismaAssetRepository(prisma);
    const edges = new PrismaEdgeRepository(prisma);
    const nodes = new PrismaNodeRepository(prisma);
    // Exercise the production HTTP controller, validation and adapters against real PostgreSQL.
    class ProbeModule {}
    Module({ controllers: [TopologyController], providers: [
      { provide: GetTopologyUseCase, useValue: new GetTopologyUseCase(segments, assets, edges, nodes) },
      { provide: ConfigureTopologyUseCase, useValue: new ConfigureTopologyUseCase(segments, assets, edges, nodes) },
    ] })(ProbeModule);
    app = await NestFactory.create(ProbeModule, { logger: false });
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.listen(0, '127.0.0.1');
    const base = await app.getUrl() + '/api/v1/topology';
    async function post(route, body, status = 201) {
      const result = await fetch(base + route, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      assert.equal(result.status, status, 'HTTP status for ' + route);
      return result.json();
    }
    phase = 'minimal configured scenario';
    await post('/segments', { id: 'lab-a', name: 'Lab A', cidr: '192.0.2.0/24' });
    await post('/segments', { id: 'lab-b', name: 'Lab B', cidr: '198.51.100.0/24' });
    await post('/assets', { id: 'server-a', name: 'Server A', type: 'SERVER', ip: '192.0.2.2', segmentId: 'lab-a' });
    await post('/assets', { id: 'server-b', name: 'Server B', type: 'SERVER', ip: '198.51.100.2', segmentId: 'lab-b' });
    await nodes.register({ nodeId: 'ESP32-01', firmwareVersion: 'test', ip: '192.0.2.1', logicalSegment: 'lab-a' });
    const segmentEdge = { source: { kind: 'SEGMENT', id: 'lab-a' }, target: { kind: 'SEGMENT', id: 'lab-b' }, relation: 'ROUTES' };
    const nodeEdge = { source: { kind: 'ESP32', id: 'ESP32-01' }, target: { kind: 'ASSET', id: 'server-b' }, relation: 'AUDITS' };
    const first = await post('/edges', segmentEdge);
    const second = await post('/edges', nodeEdge);
    const result = await fetch(base);
    assert.equal(result.status, 200);
    assert.equal(result.headers.get('cache-control'), 'no-store');
    const topology = await result.json();
    assert.equal(topology.nodes.length, 5);
    assert.equal(topology.edges.length, 2);
    assert.equal(topology.nodes.find(n => n.id === 'ASSET:server-b').segmentId, 'SEGMENT:lab-b');
    assert.equal(topology.nodes.find(n => n.id === 'ESP32:ESP32-01').status, 'ACTIVE');
    assert.deepEqual(topology.edges.find(e => e.id === first.id), { id: first.id, source: 'SEGMENT:lab-a', target: 'SEGMENT:lab-b', relation: 'ROUTES' });
    assert.deepEqual(topology.edges.find(e => e.id === second.id), { id: second.id, source: 'ESP32:ESP32-01', target: 'ASSET:server-b', relation: 'AUDITS' });
    phase = 'reuse current HU-005 status';
    await nodes.updateStatus('ESP32-01', 'ERROR', new Date(), 'probe');
    assert.equal((await (await fetch(base)).json()).nodes.find(n => n.kind === 'ESP32').status, 'ERROR');
    phase = 'HTTP validation and conflicts';
    await post('/segments', { id: 'lab-a', name: 'Duplicate ID' }, 409);
    await post('/segments', { id: 'lab-c', name: 'Lab A' }, 409);
    await post('/segments', { id: 'invalid', name: 'Bad CIDR', cidr: '192.0.2.0/33' }, 400);
    await post('/assets', { id: 'bad', name: 'Missing', type: 'SERVER', segmentId: 'absent' }, 404);
    await post('/assets', { id: 'duplicate-name', name: 'Server A', type: 'SERVER', segmentId: 'lab-a' }, 409);
    await post('/edges', segmentEdge, 409);
    await post('/edges', { ...nodeEdge, source: { kind: 'ESP32', id: 'missing' } }, 404);
    await post('/edges', { ...nodeEdge, target: { kind: 'ASSET', id: 'missing' } }, 404);
    await post('/edges', { ...nodeEdge, target: nodeEdge.source }, 400);
    await post('/edges', { ...nodeEdge, source: { kind: 'INVALID', id: 'ESP32-01' } }, 400);
    await post('/edges', { target: nodeEdge.target, relation: 'AUDITS' }, 400);
    phase = 'foreign keys and SQL checks bypassing application';
    await assert.rejects(prisma.networkAsset.create({ data: { id: 'bad-fk', name: 'Bad FK', type: 'SERVER', segmentId: 'absent' } }), e => e.code === 'P2003');
    await assert.rejects(prisma.topologyEdge.create({ data: { id: randomUUID(), sourceNodeId: 'missing', targetAssetId: 'server-a', relation: 'AUDITS' } }), e => e.code === 'P2003');
    await assert.rejects(prisma.topologyEdge.create({ data: { id: randomUUID(), sourceNodeId: 'ESP32-01', sourceAssetId: 'server-a', targetAssetId: 'server-b', relation: 'INVALID' } }));
    await assert.rejects(prisma.topologyEdge.create({ data: { id: randomUUID(), targetAssetId: 'server-b', relation: 'INVALID' } }));
    await assert.rejects(prisma.topologyEdge.create({ data: { id: randomUUID(), sourceAssetId: 'server-a', targetAssetId: 'server-a', relation: 'INVALID' } }));
    phase = 'concurrent duplicate link';
    const duplicates = await Promise.allSettled([edges.create({ id: randomUUID(), ...nodeEdge, relation: 'TESTS' }), edges.create({ id: randomUUID(), ...nodeEdge, relation: 'TESTS' })]);
    assert.equal(duplicates.filter(r => r.status === 'fulfilled').length, 1);
    assert.equal(duplicates.find(r => r.status === 'rejected').reason.constructor.name, 'DuplicateTopologyError');
    phase = 'existing audit identifier trace';
    const testCase = await prisma.testCase.create({ data: { auditId: 'HU006-AUDIT', sourceNodeId: 'ESP32-01', targetId: 'server-b', protocol: 'TCP', port: 443, vector: 'CONNECTIVITY', expectedResult: 'BLOCKED' } });
    await prisma.testExecution.create({ data: { executionId: randomUUID(), testCaseId: testCase.id, nodeId: 'ESP32-01', status: 'ERROR', evaluation: 'ERROR', evaluatedAt: new Date() } });
    const audit = await new PrismaAuditEvidenceRepository(prisma).findByAuditId('HU006-AUDIT');
    const source = topology.nodes.find(n => n.kind === 'ESP32' && n.resourceId === audit.testCases[0].sourceNodeId);
    assert.equal(source.segmentId, 'SEGMENT:lab-a');
    assert.equal(topology.nodes.find(n => n.kind === 'ASSET' && n.resourceId === audit.testCases[0].targetId).id, 'ASSET:server-b');
    phase = 'controlled query repository failure';
    await sql.query('ALTER TABLE network_segments RENAME TO network_segments_unavailable');
    const unavailable = await fetch(base);
    assert.equal(unavailable.status, 500);
    assert.equal((await unavailable.json()).message, 'Topology operation failed');
    console.log('PASS HU-006: migrations, real PostgreSQL FKs/checks/conflicts, HTTP 2 segments + 2 assets + 1 ESP32 + 2 edges, HU-005 state and audit IDs.');
  } finally {
    if (app) await app.close();
    if (prisma) await prisma.$disconnect();
    if (created) {
      await sql.query('ROLLBACK');
      await sql.query('SET search_path TO public');
      await sql.query('DROP SCHEMA "' + schema + '" CASCADE');
    }
    await sql.end();
  }
}
run().catch(() => { console.error('FAIL HU-006 integration at: ' + phase + ' (details suppressed).'); process.exitCode = 1; });
