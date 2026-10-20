// Optional HU-007 integration check: real HTTP + Prisma/PostgreSQL, isolated from MQTT.
// Run after build and migrations.
require('reflect-metadata');
const assert = require('node:assert/strict');
const { randomUUID, randomBytes } = require('node:crypto');
const { resolve } = require('node:path');
require('dotenv').config({ path: resolve(__dirname, '..', '.env'), quiet: true });
process.env.MQTT_ENABLED = 'false';
process.env.JWT_SECRET = randomBytes(32).toString('hex');
process.env.JWT_EXPIRES_IN = '3600s';

const { ValidationPipe } = require('@nestjs/common');
const { ConfigService } = require('@nestjs/config');
const { WsAdapter } = require('@nestjs/platform-ws');
const { NestFactory } = require('@nestjs/core');
const { AppModule } = require('../dist/app.module');
const { PrismaService } = require('../dist/shared/infrastructure/persistence/prisma.service');

let phase = 'startup';
async function run() {
  let app;
  let observer;
  let cleanupAllowed = false;
  const probeNodeId = `hu007-node-${randomUUID()}`;
  let createdTestCaseId = null;

  try {
    app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
    app.useWebSocketAdapter(new WsAdapter(app));
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.listen(0, '127.0.0.1');

    observer = new PrismaService(app.get(ConfigService));
    const { TOKEN_SERVICE_PORT } = require('../dist/modules/auth/application/ports/token-service.port');
    const token = await app.get(TOKEN_SERVICE_PORT).sign({ sub: randomUUID(), username: 'hu007-probe' });
    const authorization = { Authorization: `Bearer ${token}` };
    const baseUrl = await app.getUrl();
    const registerUrl = `${baseUrl}/api/v1/nodes/register`;
    const testCasesUrl = `${baseUrl}/api/v1/test-cases`;

    phase = 'prerequisite node registration';
    const nodeRes = await fetch(registerUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authorization },
      body: JSON.stringify({
        node_id: probeNodeId,
        firmware_version: '1.0.0',
        ip: '192.168.99.10',
        logical_segment: 'hu007-verification',
      }),
      signal: AbortSignal.timeout(10000),
    });
    assert.equal(nodeRes.status, 200);
    cleanupAllowed = true;
    console.log('PASS: Prerequisite node registered successfully.');

    phase = 'POST /api/v1/test-cases valid creation';
    const testCasePayload = {
      auditId: 'AUD-001',
      sourceNodeId: probeNodeId,
      targetId: 'SERVER-01',
      protocol: 'TCP',
      port: 443,
      vector: 'CONNECTIVITY',
      expectedResult: 'BLOCKED',
    };

    const postRes = await fetch(testCasesUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authorization },
      body: JSON.stringify(testCasePayload),
      signal: AbortSignal.timeout(10000),
    });
    assert.equal(postRes.status, 201);
    const postBody = await postRes.json();
    assert.ok(postBody.id);
    createdTestCaseId = postBody.id;
    assert.equal(postBody.auditId, testCasePayload.auditId);
    assert.equal(postBody.sourceNodeId, testCasePayload.sourceNodeId);
    assert.equal(postBody.targetId, testCasePayload.targetId);
    assert.equal(postBody.protocol, testCasePayload.protocol);
    assert.equal(postBody.port, testCasePayload.port);
    assert.equal(postBody.vector, testCasePayload.vector);
    assert.equal(postBody.expectedResult, testCasePayload.expectedResult);
    assert.ok(Number.isFinite(Date.parse(postBody.createdAt)));
    console.log('PASS: Test case created via HTTP POST (status 201) and returned expected payload.');

    phase = 'Direct PostgreSQL persistence check via Prisma';
    const persisted = await observer.testCase.findUnique({ where: { id: createdTestCaseId } });
    assert.ok(persisted);
    assert.equal(persisted.auditId, testCasePayload.auditId);
    assert.equal(persisted.sourceNodeId, testCasePayload.sourceNodeId);
    assert.equal(persisted.targetId, testCasePayload.targetId);
    assert.equal(persisted.protocol, testCasePayload.protocol);
    assert.equal(persisted.port, testCasePayload.port);
    assert.equal(persisted.vector, 'CONNECTIVITY');
    assert.equal(persisted.expectedResult, 'BLOCKED');
    console.log('PASS: Test case persisted in PostgreSQL and verified by independent Prisma query.');

    phase = 'GET /api/v1/test-cases/:id verification';
    const getRes = await fetch(`${testCasesUrl}/${createdTestCaseId}`, {
      method: 'GET',
      headers: { 'Accept': 'application/json', ...authorization },
      signal: AbortSignal.timeout(10000),
    });
    assert.equal(getRes.status, 200);
    const getBody = await getRes.json();
    assert.equal(getBody.id, createdTestCaseId);
    assert.equal(getBody.auditId, testCasePayload.auditId);
    assert.equal(getBody.sourceNodeId, testCasePayload.sourceNodeId);
    console.log('PASS: Test case retrieved via HTTP GET /test-cases/:id preserves exact definition.');

    phase = 'Non-existent sourceNodeId rejection';
    const nonExistentNodeId = `non-existent-${randomUUID()}`;
    const invalidNodeRes = await fetch(testCasesUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authorization },
      body: JSON.stringify({
        ...testCasePayload,
        sourceNodeId: nonExistentNodeId,
      }),
      signal: AbortSignal.timeout(10000),
    });
    assert.equal(invalidNodeRes.status, 404);
    const nonExistentCount = await observer.testCase.count({ where: { sourceNodeId: nonExistentNodeId } });
    assert.equal(nonExistentCount, 0);
    console.log('PASS: Non-existent source node rejected (status 404) and no row persisted.');

    phase = 'Invalid port rejection';
    const invalidPortRes = await fetch(testCasesUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authorization },
      body: JSON.stringify({
        ...testCasePayload,
        port: 70000,
      }),
      signal: AbortSignal.timeout(10000),
    });
    assert.equal(invalidPortRes.status, 400);
    console.log('PASS: Out-of-range port rejected (status 400).');

    phase = 'Invalid expected result rejection (PASS/FAIL)';
    const passResultRes = await fetch(testCasesUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authorization },
      body: JSON.stringify({
        ...testCasePayload,
        expectedResult: 'PASS',
      }),
      signal: AbortSignal.timeout(10000),
    });
    assert.equal(passResultRes.status, 400);
    console.log('PASS: Execution result PASS rejected (status 400).');
  } finally {
    try {
      if (cleanupAllowed) {
        if (createdTestCaseId) {
          await observer.testCase.deleteMany({ where: { id: createdTestCaseId } });
        }
        await observer.esp32Node.deleteMany({ where: { nodeId: probeNodeId } });
        console.log('PASS: Probe test data cleaned up successfully.');
      }
    } catch {
      console.error('Probe cleanup warning');
    } finally {
      try { await app?.close(); } finally { await observer?.$disconnect(); }
    }
  }
}

run().catch((err) => {
  console.error('HU-007 verification failed at phase: ' + phase, err);
  process.exitCode = 1;
});
