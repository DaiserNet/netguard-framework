// HU-016 integration reuses PostgreSQL and the existing disposable-schema convention.
require('reflect-metadata');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { Client } = require('pg');
const { PrismaPg } = require('@prisma/adapter-pg');
const { PrismaClient } = require('../dist/generated/prisma/client');
const { PrismaAuditHistoryRepository } = require('../dist/modules/audits/infrastructure/persistence/prisma-audit-history.repository');
const { PrismaAuditEvidenceRepository } = require('../dist/modules/audits/infrastructure/persistence/prisma-audit-evidence.repository');
const { ListAuditHistoryUseCase } = require('../dist/modules/audits/application/list-audit-history.use-case');
const { GetAuditByIdUseCase } = require('../dist/modules/audits/application/get-audit-by-id.use-case');
const { AuditsModule } = require('../dist/modules/audits/audits.module');
const { PrismaService } = require('../dist/shared/infrastructure/persistence/prisma.service');
const { NestFactory } = require('@nestjs/core');
const { Logger, Module, ValidationPipe } = require('@nestjs/common');
const { ConfigModule } = require('@nestjs/config');
require('dotenv').config({ path: path.resolve(__dirname, '../.env'), quiet: true });
let phase = 'connect';

async function run() {
  const schema = 'hu016_probe_' + randomUUID().replaceAll('-', '');
  assert.match(schema, /^hu016_probe_[a-f0-9]{32}$/);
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
    prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url.toString() }, { schema }), log: [{ emit: 'event', level: 'query' }] });
    const queries = [];
    prisma.$on('query', event => queries.push(event.query));
    phase = 'fixtures';
    for (const nodeId of ['node-1', 'node-2']) await prisma.esp32Node.create({ data: {
      nodeId, firmwareVersion: 'test', ip: '192.0.2.1', logicalSegment: 'hu016-test',
    } });
    const caseData = (auditId, sourceNodeId, createdAt) => ({ auditId, sourceNodeId, createdAt: new Date(createdAt),
      targetId: 'target', protocol: 'TCP', port: 443, vector: 'CONNECTIVITY', expectedResult: 'BLOCKED' });
    const old = await prisma.testCase.create({ data: caseData('old', 'node-1', '2026-09-01T00:00:00Z') });
    const middle = await prisma.testCase.create({ data: caseData('middle', 'node-2', '2026-09-02T00:00:00Z') });
    const recent = await prisma.testCase.create({ data: caseData('recent', 'node-1', '2026-09-03T00:00:00Z') });
    const recentSecond = await prisma.testCase.create({ data: caseData('recent', 'node-2', '2026-09-04T00:00:00Z') });
    await prisma.testCase.create({ data: caseData('tie-empty', 'node-1', '2026-09-03T00:00:00Z') });
    // A later case on an old audit must not change its historical creation date.
    await prisma.testCase.create({ data: caseData('old', 'node-2', '2026-09-06T00:00:00Z') });
    async function addExecution(testCase, evaluation, offset) {
      const timestamp = new Date(testCase.createdAt.getTime() + offset * 1000);
      const execution = await prisma.testExecution.create({ data: { executionId: randomUUID(), testCaseId: testCase.id,
        nodeId: testCase.sourceNodeId, status: evaluation === null ? 'PENDING' : evaluation === 'ERROR' ? 'ERROR' : 'COMPLETED',
        createdAt: timestamp, sentAt: evaluation === null ? null : timestamp } });
      if (evaluation === null) return execution;
      let event;
      if (evaluation !== 'ERROR') {
        event = await prisma.telemetryEvent.create({ data: { executionId: execution.executionId, auditId: testCase.auditId,
          sourceNodeId: testCase.sourceNodeId, targetId: testCase.targetId, vector: testCase.vector,
          observedResult: evaluation === 'PASS' ? 'BLOCKED' : 'ALLOWED', timestamp, eventKey: 'fixture', durationMs: 12,
          details: { raw: 'x'.repeat(10000), fixture: true },
          evidence: { create: { auditId: testCase.auditId, executionId: execution.executionId, testCaseId: testCase.id,
            nodeId: testCase.sourceNodeId, sourceNodeId: testCase.sourceNodeId, targetId: testCase.targetId,
            protocol: testCase.protocol, port: testCase.port, vector: testCase.vector, expectedResult: testCase.expectedResult,
            executionCreatedAt: timestamp, sentAt: timestamp, durationMs: 12 } },
        } });
      }
      return prisma.testExecution.update({ where: { executionId: execution.executionId }, data: {
        evaluation, evaluatedAt: timestamp, evaluationTelemetryId: event?.id ?? null,
      } });
    }
    await addExecution(old, 'PASS', 1);
    await addExecution(middle, 'FAIL', 1);
    // Deliberately insert out of chronological order.
    await addExecution(recent, null, 4);
    await addExecution(recent, 'ERROR', 3);
    await addExecution(recent, 'PASS', 1);
    await addExecution(recentSecond, 'FAIL', 1);

    const snapshot = () => Promise.all([
      prisma.testCase.findMany({ orderBy: { id: 'asc' } }),
      prisma.testExecution.findMany({ orderBy: { executionId: 'asc' } }),
      prisma.auditEvidence.findMany({ orderBy: { telemetryId: 'asc' } }),
      prisma.telemetryEvent.findMany({ orderBy: { id: 'asc' } }),
      prisma.esp32Node.findMany({ orderBy: { nodeId: 'asc' } }),
    ]);
    const before = await snapshot();
    const list = new ListAuditHistoryUseCase(new PrismaAuditHistoryRepository(prisma));
    const get = new GetAuditByIdUseCase(new PrismaAuditEvidenceRepository(prisma));
    const ids = page => page.items.map(item => item.auditId);
    phase = 'summaries and one-statement pagination';
    queries.length = 0;
    const all = await list.execute();
    assert.equal(queries.length, 1, 'listing must use one query regardless of audit count');
    assert(!/audit_evidence|telemetry_events|details|INSERT|UPDATE|DELETE/i.test(queries[0]));
    assert.deepEqual(ids(all), ['recent', 'tie-empty', 'middle', 'old']);
    assert.equal(all.total, 4);
    assert.deepEqual(all.items[0], { auditId: 'recent', createdAt: new Date('2026-09-03T00:00:00Z'),
      nodeIds: ['node-1', 'node-2'], testCaseCount: 2, executionCount: 4, results: { PASS: 1, FAIL: 1, ERROR: 1 } });
    assert.deepEqual(all.items[1].results, { PASS: 0, FAIL: 0, ERROR: 0 });
    assert.equal(all.items[1].executionCount, 0);
    assert.deepEqual(ids(await list.execute({ page: '2', pageSize: '2' })), ['middle', 'old']);
    assert.deepEqual(await list.execute({ page: 3, pageSize: 2 }), { items: [], total: 4, page: 3, pageSize: 2 });
    assert.deepEqual(await list.execute({ nodeId: 'missing' }), { items: [], total: 0, page: 1, pageSize: 20 });
    phase = 'inclusive grouped-date and AND filters';
    assert.deepEqual(ids(await list.execute({ from: '2026-09-02T00:00:00Z', to: '2026-09-03T00:00:00Z' })), ['recent', 'tie-empty', 'middle']);
    assert.deepEqual(ids(await list.execute({ from: '2026-09-04T00:00:00Z' })), []);
    assert.deepEqual(ids(await list.execute({ to: '2026-09-01T00:00:00Z' })), ['old']);
    assert.deepEqual(ids(await list.execute({ nodeId: 'node-2' })), ['recent', 'middle', 'old']);
    assert.deepEqual(ids(await list.execute({ evaluation: 'PASS' })), ['recent', 'old']);
    assert.deepEqual(ids(await list.execute({ evaluation: 'FAIL' })), ['recent', 'middle']);
    assert.deepEqual(ids(await list.execute({ evaluation: 'ERROR' })), ['recent']);
    const combined = await list.execute({ from: '2026-09-02T00:00:00Z', to: '2026-09-03T00:00:00Z', nodeId: 'node-2', evaluation: 'ERROR', pageSize: 1 });
    assert.deepEqual(ids(combined), ['recent']);
    assert.equal(combined.total, 1);
    assert.deepEqual(combined.items[0].results, { PASS: 1, FAIL: 1, ERROR: 1 });
    // node/evaluation are independent audit-level existential filters, even across cases.
    assert.deepEqual(ids(await list.execute({ nodeId: 'node-2', evaluation: 'PASS' })), ['recent', 'old']);
    phase = 'HU-013 chronological detail and bounded query count';
    queries.length = 0;
    const detail = await get.execute('recent');
    assert(queries.length <= 4, 'nested detail must not issue one query per execution');
    assert.deepEqual(detail.testCases[0].executions.map(e => e.evaluation), ['PASS', 'ERROR', null]);
    assert.equal(detail.testCases[1].executions[0].evaluation, 'FAIL');
    assert.equal(detail.testCases[0].executions[0].evidence[0].details.raw.length, 10000);
    await assert.rejects(get.execute('missing'), /does not exist/);
    phase = 'read-only transaction';
    await prisma.$transaction(async tx => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      await new ListAuditHistoryUseCase(new PrismaAuditHistoryRepository(tx)).execute({ evaluation: 'PASS' });
      await new GetAuditByIdUseCase(new PrismaAuditEvidenceRepository(tx)).execute('recent');
    });
    phase = 'Nest wiring, REST validation and serialization';
    Logger.overrideLogger(false);
    class ProbeModule {}
    Module({ imports: [ConfigModule.forRoot({ isGlobal: true }), AuditsModule] })(ProbeModule);
    app = await NestFactory.create(ProbeModule, { logger: false });
    app.get(PrismaService).$queryRaw = prisma.$queryRaw.bind(prisma);
    app.get(PrismaService).testCase.findMany = prisma.testCase.findMany.bind(prisma.testCase);
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.listen(0, '127.0.0.1');
    const urlBase = await app.getUrl();
    const fetchHistory = query => fetch(urlBase + '/api/v1/audits' + query);
    const response = await fetchHistory('?evaluation=ERROR&page=1&pageSize=1');
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const body = await response.json();
    assert.equal(body.items[0].createdAt, '2026-09-03T00:00:00.000Z');
    assert.equal(body.total, 1);
    const detailResponse = await fetchHistory('/recent');
    assert.equal(detailResponse.status, 200);
    const execution = (await detailResponse.json()).testCases[0].executions[0];
    assert.equal(execution.observedResult, 'BLOCKED');
    assert.equal(execution.durationMs, 12);
    assert.equal(execution.evaluation, 'PASS');
    assert.equal((await fetchHistory('/missing')).status, 404);
    for (const query of ['?from=invalid', '?from=2026-02-30T00:00:00Z', '?from=2026-09-06T00:00:00Z&to=2026-09-01T00:00:00Z',
      '?evaluation=UNKNOWN', '?page=0', '?pageSize=101', '?page=1&page=2', '?pageSize=1.5', '?sort=bad', '?nodeId=']) {
      assert.equal((await fetchHistory(query)).status, 400, query);
    }
    phase = 'no historical mutation';
    assert.deepEqual(await snapshot(), before);
    console.log('PASS HU-016: four audits, two nodes, PASS/FAIL/ERROR/null, UTC AND filters, stable ordering, pagination, full summaries, one-query listing, HU-013 detail, read-only transaction, REST 200/400/404 and unchanged persisted data.');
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
run().catch(error => {
  console.error('FAIL HU-016 integration at: ' + phase + ' (' + (error.code || error.name) + ').');
  if (error.code === 'ERR_ASSERTION') console.error(error.message);
  process.exitCode = 1;
});
