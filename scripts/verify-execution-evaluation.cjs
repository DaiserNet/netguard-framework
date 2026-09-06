// HU-014 integration reuses PostgreSQL, with disposable isolated fixtures.
require('reflect-metadata');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { Client } = require('pg');
const { PrismaPg } = require('@prisma/adapter-pg');
const { PrismaClient } = require('../dist/generated/prisma/client');
const { PrismaTelemetryRepository } = require('../dist/modules/test-cases/infrastructure/persistence/prisma-telemetry.repository');
const { PrismaExecutionEvaluationRepository } = require('../dist/modules/audits/infrastructure/persistence/prisma-execution-evaluation.repository');
const { PrismaAuditEvidenceRepository } = require('../dist/modules/audits/infrastructure/persistence/prisma-audit-evidence.repository');
const { EvaluateExecutionUseCase } = require('../dist/modules/audits/application/evaluate-execution.use-case');
const { StoreAuditEvidenceUseCase } = require('../dist/modules/audits/application/store-audit-evidence.use-case');
const { ReceiveTelemetryUseCase } = require('../dist/modules/test-cases/application/receive-telemetry.use-case');
const { toAuditResponse } = require('../dist/modules/audits/infrastructure/http/dto/audit.response');
require('dotenv').config({ path: path.resolve(__dirname, '../.env'), quiet: true });
let phase = 'connect';

async function run() {
  const schema = 'hu014_probe_' + randomUUID().replaceAll('-', '');
  assert.match(schema, /^hu014_probe_[a-f0-9]{32}$/);
  const sql = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000 });
  let prisma, created = false;
  try {
    await sql.connect();
    await sql.query('CREATE SCHEMA "' + schema + '"');
    created = true;
    await sql.query('SET search_path TO "' + schema + '"');
    const migrations = path.resolve(__dirname, '../prisma/migrations');
    phase = 'migrations';
    for (const name of fs.readdirSync(migrations).filter(n => /^\d/.test(n)).sort()) {
      await sql.query(fs.readFileSync(path.join(migrations, name, 'migration.sql'), 'utf8'));
    }
    // Raw lock SQL uses the same search_path as Prisma's generated queries.
    const url = new URL(process.env.DATABASE_URL);
    url.searchParams.set('options', '-c search_path=' + schema);
    prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url.toString() }, { schema }) });
    const now = new Date('2026-09-06T14:00:00Z');
    const nodeId = 'hu014-node';
    await prisma.esp32Node.create({ data: { nodeId, firmwareVersion: 'test', ip: '192.0.2.1', logicalSegment: 'test' } });
    const testCase = await prisma.testCase.create({ data: { auditId: 'hu014', sourceNodeId: nodeId,
      targetId: 'target', protocol: 'TCP', port: 443, vector: 'CONNECTIVITY', expectedResult: 'BLOCKED' } });
    const ids = Array.from({ length: 4 }, () => randomUUID());
    for (let i = 0; i < ids.length; i++) {
      await prisma.testExecution.create({ data: { executionId: ids[i], testCaseId: testCase.id, nodeId,
        status: i === 2 ? 'ERROR' : 'SENT' } });
    }
    const evaluation = new EvaluateExecutionUseCase(new PrismaExecutionEvaluationRepository(prisma), { now: () => now });
    const store = new StoreAuditEvidenceUseCase(new PrismaTelemetryRepository(prisma), evaluation);
    const receive = new ReceiveTelemetryUseCase(
      { findById: executionId => prisma.testExecution.findUnique({ where: { executionId } }) },
      { findById: id => prisma.testCase.findUnique({ where: { id } }) },
      { findById: nodeId => prisma.esp32Node.findUnique({ where: { nodeId } }) },
      store, { now: () => now }, evaluation);
    const payload = { executionId: ids[0], testCaseId: testCase.id, auditId: 'hu014', nodeId, sourceNodeId: nodeId,
      targetId: 'target', vector: 'CONNECTIVITY', observedResult: 'BLOCKED', timestamp: now.toISOString(),
      eventId: 'first', details: {} };
    phase = 'PASS FAIL ERROR and concurrent redelivery';
    await Promise.all(Array.from({ length: 5 }, () => receive.execute(payload)));
    await receive.execute({ ...payload, executionId: ids[1], observedResult: 'ALLOWED' });
    await receive.execute({ ...payload, executionId: ids[2] });
    await assert.rejects(receive.execute({ ...payload, executionId: ids[3], observedResult: undefined }));
    const read = id => prisma.testExecution.findUnique({ where: { executionId: id } });
    assert.deepEqual(await Promise.all(ids.map(async id => (await read(id)).evaluation)), ['PASS', 'FAIL', 'ERROR', 'ERROR']);
    assert.equal(await prisma.auditEvidence.count(), 3);
    const first = await read(ids[0]);
    await evaluation.execute(ids[0]);
    assert.equal((await read(ids[0])).evaluatedAt.toISOString(), first.evaluatedAt.toISOString());
    assert.equal(await prisma.telemetryEvent.count(), 3);
    phase = 'newer evidence, stale delivery and immutable snapshots';
    await receive.execute({ ...payload, eventId: 'later', timestamp: '2026-09-06T14:01:00Z', observedResult: 'ALLOWED' });
    await receive.execute(payload);
    assert.equal((await read(ids[0])).evaluation, 'FAIL');
    const selected = await prisma.telemetryEvent.findUnique({ where: { id: (await read(ids[0])).evaluationTelemetryId } });
    assert.equal(selected.eventId, 'later');
    await assert.rejects(prisma.auditEvidence.update({ where: { telemetryId: first.evaluationTelemetryId }, data: { expectedResult: 'ALLOWED' } }));
    phase = 'uncorrelated input and controlled not-found';
    await assert.rejects(receive.execute({ ...payload, executionId: randomUUID(), observedResult: undefined }));
    await assert.rejects(receive.execute({ ...payload, nodeId: 'wrong', observedResult: undefined }));
    await assert.rejects(evaluation.execute(randomUUID()), /does not exist/);
    assert.equal(await prisma.testExecution.count(), 4);
    phase = 'audit response';
    const audit = await new PrismaAuditEvidenceRepository(prisma).findByAuditId('hu014');
    const response = toAuditResponse(audit);
    assert.equal(response.testCases[0].executions.find(e => e.executionId === ids[0]).evaluation, 'FAIL');
    assert.equal(response.testCases[0].executions.find(e => e.executionId === ids[3]).evaluation, 'ERROR');
    assert.equal(response.testCases[0].executions.find(e => e.executionId === ids[3]).evaluationTelemetryId, null);
    console.log('PASS HU-014: PostgreSQL PASS/FAIL/ERROR, correlated incomplete input, concurrency, idempotency, source trace, stale delivery, immutability and audit response.');
  } finally {
    if (prisma) await prisma.$disconnect();
    if (created) {
      await sql.query('ROLLBACK');
      await sql.query('SET search_path TO public');
      await sql.query('DROP SCHEMA "' + schema + '" CASCADE');
    }
    await sql.end();
  }
}
run().catch(() => { console.error('FAIL HU-014 integration at: ' + phase + ' (details suppressed).'); process.exitCode = 1; });
