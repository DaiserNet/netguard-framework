// Optional HU-013 integration, using the existing PostgreSQL infrastructure.
// All fixtures live in a generated isolated schema; no existing audit is modified.
require('reflect-metadata');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { Client } = require('pg');
const { PrismaPg } = require('@prisma/adapter-pg');
const { PrismaClient } = require('../dist/generated/prisma/client');
const { PrismaTelemetryRepository } = require('../dist/modules/test-cases/infrastructure/persistence/prisma-telemetry.repository');
const { PrismaAuditEvidenceRepository } = require('../dist/modules/audits/infrastructure/persistence/prisma-audit-evidence.repository');
const { StoreAuditEvidenceUseCase } = require('../dist/modules/audits/application/store-audit-evidence.use-case');
const { GetAuditByIdUseCase } = require('../dist/modules/audits/application/get-audit-by-id.use-case');
const { ReceiveTelemetryUseCase } = require('../dist/modules/test-cases/application/receive-telemetry.use-case');
const { AuditsModule } = require('../dist/modules/audits/audits.module');
const { PrismaService } = require('../dist/shared/infrastructure/persistence/prisma.service');
const { NestFactory } = require('@nestjs/core');
const { Logger, Module } = require('@nestjs/common');
const { ConfigModule } = require('@nestjs/config');
require('dotenv').config({ path: path.resolve(__dirname, '../.env'), quiet: true });
let phase = 'connect';

async function run() {
  const schema = 'hu013_probe_' + randomUUID().replaceAll('-', '');
  assert.match(schema, /^hu013_probe_[a-f0-9]{32}$/);
  const sql = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000 });
  let prisma, app, created = false;
  try {
    await sql.connect();
    await sql.query('CREATE SCHEMA "' + schema + '"');
    created = true;
    await sql.query('SET search_path TO "' + schema + '"');
    phase = 'existing migrations';
    const migrations = path.resolve(__dirname, '../prisma/migrations');
    for (const name of fs.readdirSync(migrations).filter(n => /^\d/.test(n)).sort()) {
      if (name.includes('hu013')) continue;
      await sql.query(fs.readFileSync(path.join(migrations, name, 'migration.sql'), 'utf8'));
    }
    prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }, { schema }) });
    const nodeId = 'hu013-probe';
    const testCaseId = randomUUID(), firstId = randomUUID(), secondId = randomUUID();
    const now = new Date('2026-09-06T12:00:00Z');
    await sql.query(`INSERT INTO esp32_nodes (node_id, firmware_version, ip, logical_segment, updated_at)
      VALUES ($1, 'test', '192.0.2.1', 'isolated-test', $2)`, [nodeId, now]);
    await sql.query(`INSERT INTO test_cases (id, audit_id, source_node_id, target_id, protocol, port, vector, expected_result)
      VALUES ($1, 'hu013-audit', $2, 'target', 'TCP', 443, 'CONNECTIVITY', 'BLOCKED')`, [testCaseId, nodeId]);
    for (const id of [firstId, secondId]) await sql.query(`INSERT INTO test_executions
      (execution_id, test_case_id, node_id, status, created_at, sent_at, updated_at) VALUES ($1,$2,$3,'SENT',$4,$4,$4)`, [id, testCaseId, nodeId, now]);
    const legacyId = randomUUID();
    await sql.query(`INSERT INTO telemetry_events
      (id, execution_id, audit_id, source_node_id, target_id, vector, observed_result, timestamp, details)
      VALUES ($1,$2,'hu013-audit',$3,'target','CONNECTIVITY','ALLOWED',$4,'{"legacy":true}')`, [legacyId, firstId, nodeId, now]);
    phase = 'HU-013 migration and historical preservation';
    await sql.query(fs.readFileSync(path.join(migrations, '20260906080000_hu013_audit_evidence/migration.sql'), 'utf8'));
    assert.equal(await prisma.auditEvidence.count(), 1);
    assert.equal((await prisma.auditEvidence.findUnique({ where: { telemetryId: legacyId } })).expectedResult, 'BLOCKED');

    const repository = new PrismaTelemetryRepository(prisma);
    const store = new StoreAuditEvidenceUseCase(repository, { execute: async () => {} });
    const receive = new ReceiveTelemetryUseCase(
      { findById: executionId => prisma.testExecution.findUnique({ where: { executionId } }) },
      { findById: id => prisma.testCase.findUnique({ where: { id } }) },
      { findById: nodeId => prisma.esp32Node.findUnique({ where: { nodeId } }) },
      store, { now: () => new Date() }, { execute: async () => {} });
    const payload = { executionId: firstId, testCaseId, auditId: 'hu013-audit', nodeId, sourceNodeId: nodeId,
      targetId: 'target', vector: 'CONNECTIVITY', observedResult: 'ALLOWED', timestamp: '2026-09-06T12:00:01Z',
      eventId: 'first', durationMs: 18, details: { nested: { ports: [443], reachable: true }, error: null } };
    phase = 'atomic persistence, concurrent idempotency and legitimate events';
    await Promise.all([receive.execute(payload), receive.execute(payload)]);
    await receive.execute({ ...payload, eventId: 'second', timestamp: '2026-09-06T12:00:02Z' });
    await receive.execute({ ...payload, executionId: secondId });
    await assert.rejects(receive.execute({ ...payload, details: { altered: true } }), /identity/);
    assert.equal(await prisma.telemetryEvent.count(), 4);
    assert.equal(await prisma.auditEvidence.count(), 4);
    const testCase = await prisma.testCase.findUnique({ where: { id: testCaseId } });
    const execution = await prisma.testExecution.findUnique({ where: { executionId: firstId } });
    const event = { executionId: firstId, auditId: payload.auditId, sourceNodeId: nodeId, targetId: 'target',
      vector: 'CONNECTIVITY', observedResult: 'ALLOWED', timestamp: now, receivedAt: now, details: {} };
    // Invalid FK in the nested snapshot must leave neither row behind.
    await assert.rejects(repository.append(event, { auditId: payload.auditId, executionId: firstId,
      testCaseId: randomUUID(), nodeId, sourceNodeId: nodeId, targetId: 'target', protocol: 'TCP', port: 443,
      vector: 'CONNECTIVITY', expectedResult: 'BLOCKED', executionCreatedAt: now, sentAt: now, durationMs: null }));
    assert.equal(await prisma.telemetryEvent.count(), 4);
    phase = 'database immutability';
    await assert.rejects(prisma.telemetryEvent.update({ where: { id: legacyId }, data: { details: {} } }));
    await assert.rejects(prisma.auditEvidence.update({ where: { telemetryId: legacyId }, data: { expectedResult: 'ALLOWED' } }));
    await assert.rejects(prisma.auditEvidence.delete({ where: { telemetryId: legacyId } }));
    phase = 'audit query and separated executions';
    const get = new GetAuditByIdUseCase(new PrismaAuditEvidenceRepository(prisma));
    const audit = await get.execute('hu013-audit');
    assert.equal(audit.testCases.length, 1);
    assert.equal(audit.testCases[0].executions.length, 2);
    assert.deepEqual(audit.testCases[0].executions.map(e => e.evidence.length).sort(), [1, 3]);
    const evidence = audit.testCases[0].executions.flatMap(e => e.evidence);
    assert.deepEqual(evidence.find(e => e.eventId === 'first').details, payload.details);
    assert(evidence.every(e => e.expectedResult === 'BLOCKED' && e.observedResult === 'ALLOWED'));
    assert.equal(execution.status, 'SENT');
    assert.equal(testCase.expectedResult, 'BLOCKED');
    await assert.rejects(get.execute('missing'), /does not exist/);

    phase = 'Nest module wiring and REST';
    Logger.overrideLogger(false);
    class ProbeModule {}
    Module({ imports: [ConfigModule.forRoot({ isGlobal: true }), AuditsModule] })(ProbeModule);
    app = await NestFactory.create(ProbeModule, { logger: false });
    // Redirect the module's existing Prisma service to the isolated probe schema.
    app.get(PrismaService).testCase.findMany = prisma.testCase.findMany.bind(prisma.testCase);
    app.setGlobalPrefix('api/v1');
    await app.listen(0, '127.0.0.1');
    const url = await app.getUrl();
    const response = await fetch(url + '/api/v1/audits/hu013-audit');
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.auditId, 'hu013-audit');
    assert.equal(body.testCases[0].executions.length, 2);
    assert.equal((await fetch(url + '/api/v1/audits/missing')).status, 404);
    console.log('PASS HU-013: legacy migration, JSONB, relations, concurrent idempotency, atomic rollback, immutability, separate executions and REST 200/404.');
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
run().catch(() => { console.error('FAIL HU-013 integration at: ' + phase + ' (details suppressed).'); process.exitCode = 1; });
