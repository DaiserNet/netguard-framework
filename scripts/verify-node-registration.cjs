// Optional HU-003 integration check: real HTTP + Prisma/PostgreSQL, isolated from MQTT.
// Run after build and migrations. Only randomly generated probe nodes are removed.
require('reflect-metadata');
const assert = require('node:assert/strict');
const { randomUUID, randomBytes } = require('node:crypto');
const { resolve } = require('node:path');
require('dotenv').config({ path: resolve(__dirname, '..', '.env'), quiet: true });
// This affects this verification process only; it does not change .env or a running backend.
process.env.MQTT_ENABLED = 'false';
process.env.JWT_SECRET = randomBytes(32).toString('hex');
process.env.JWT_EXPIRES_IN = '3600s';

const { ValidationPipe } = require('@nestjs/common');
const { ConfigService } = require('@nestjs/config');
const { WsAdapter } = require('@nestjs/platform-ws');
const { NestFactory } = require('@nestjs/core');
const { AppModule } = require('../dist/app.module');
const { PrismaService } = require('../dist/shared/infrastructure/persistence/prisma.service');
const { NODE_REPOSITORY } = require('../dist/modules/nodes/application/ports/node.repository');

let phase = 'startup';
async function run() {
  let app;
  let observer;
  let cleanupAllowed = false;
  const nodeIds = [`hu003-${randomUUID()}`, `hu003-${randomUUID()}`];
  const input = {
    node_id: nodeIds[0], firmware_version: '1.0.0', ip: '192.0.2.10', logical_segment: 'hu003-verification',
  };

  try {
    app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
    app.useWebSocketAdapter(new WsAdapter(app));
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.listen(0, '127.0.0.1');
    observer = new PrismaService(app.get(ConfigService));
    const repository = app.get(NODE_REPOSITORY);
    const url = (await app.getUrl()) + '/api/v1/nodes/register';

    async function register(body) {
      const response = await fetch(url, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body), signal: AbortSignal.timeout(10000),
      });
      return { status: response.status, body: await response.json() };
    }

    phase = 'preflight database access';
    for (const nodeId of nodeIds) assert.equal(await repository.findById(nodeId), null);
    cleanupAllowed = true;

    phase = 'new node over HTTP';
    const first = await register(input);
    assert.equal(first.status, 200);
    for (const [key, value] of Object.entries(input)) assert.equal(first.body[key], value);
    for (const field of ['registered_at', 'created_at', 'updated_at']) {
      assert.ok(Number.isFinite(Date.parse(first.body[field])));
    }
    assert.equal(await observer.esp32Node.count({ where: { nodeId: input.node_id } }), 1);
    console.log('PASS: new node registered over HTTP and visible from an independent Prisma client.');

    phase = 'HTTP input validation';
    for (const body of [
      { ...input, firmware_version: undefined },
      { ...input, ip: '999.1.1.1' },
      { ...input, node_id: input.node_id + '\n' },
      { ...input, ip: 'fe80::1%eth0' },
      { ...input, registered_at: '2000-01-01T00:00:00Z' },
      { ...input, status: 'ACTIVE' },
    ]) assert.equal((await register(body)).status, 400);
    const unchanged = await repository.findById(input.node_id);
    assert.equal(unchanged.registeredAt.toISOString(), first.body.registered_at);
    console.log('PASS: invalid/missing/extra data returns 400 without modifying the node.');

    phase = 'valid re-registration and repeated delivery';
    const changed = { ...input, firmware_version: '1.1.0', ip: '2001:db8::20', logical_segment: 'hu003-second-segment' };
    const second = await register(changed);
    const repeated = await register(changed);
    for (const response of [second, repeated]) {
      assert.equal(response.status, 200);
      for (const [key, value] of Object.entries(changed)) assert.equal(response.body[key], value);
      assert.equal(response.body.created_at, first.body.created_at);
      assert.ok(Date.parse(response.body.registered_at) >= Date.parse(first.body.registered_at));
      assert.ok(Date.parse(response.body.updated_at) >= Date.parse(first.body.updated_at));
    }
    assert.equal(await observer.esp32Node.count({ where: { nodeId: input.node_id } }), 1);
    const stored = await repository.findById(input.node_id);
    assert.equal(stored.firmwareVersion, changed.firmware_version);
    assert.equal(stored.ip, changed.ip);
    assert.equal(stored.logicalSegment, changed.logical_segment);
    console.log('PASS: re-registration updates metadata, preserves created_at and keeps exactly one row.');

    phase = 'database identity uniqueness';
    await assert.rejects(
      observer.esp32Node.create({ data: {
        nodeId: input.node_id, firmwareVersion: '1.0.0', ip: '192.0.2.11', logicalSegment: 'hu003-duplicate',
      } }),
      (error) => error.code === 'P2002',
    );
    console.log('PASS: PostgreSQL rejects a duplicate node_id independently of the use case.');

    phase = 'simultaneous initial registrations';
    const concurrent = await Promise.allSettled(Array.from({ length: 8 }, () => register({ ...input, node_id: nodeIds[1] })));
    for (const result of concurrent) {
      assert.equal(result.status, 'fulfilled');
      assert.equal(result.value.status, 200);
    }
    assert.equal(await observer.esp32Node.count({ where: { nodeId: nodeIds[1] } }), 1);
    console.log('PASS: eight simultaneous registrations succeed with exactly one persisted row.');

    phase = 'persistence after backend shutdown';
    await app.close();
    app = undefined;
    assert.equal((await observer.esp32Node.findUniqueOrThrow({ where: { nodeId: input.node_id } })).firmwareVersion, changed.firmware_version);
    console.log('PASS: node data remains readable after the verification backend closes.');
  } finally {
    try {
      if (cleanupAllowed) {
        await observer.esp32Node.deleteMany({ where: { nodeId: { in: nodeIds } } });
        assert.equal(await observer.esp32Node.count({ where: { nodeId: { in: nodeIds } } }), 0);
        console.log('PASS: only this run\'s two generated probe IDs were cleaned up.');
      }
    } catch {
      console.error('Probe cleanup failed; review only these node IDs: ' + nodeIds.join(', '));
      process.exitCode = 1;
    } finally {
      try { await app?.close(); } finally { await observer?.$disconnect(); }
    }
  }
}

run().catch(() => {
  console.error('HU-003 verification failed at: ' + phase + '.');
  console.error('Check the build, applied migrations and PostgreSQL configuration.');
  process.exitCode = 1;
});
