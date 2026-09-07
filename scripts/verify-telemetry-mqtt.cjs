// HU-012: real MQTT 5/mTLS transport with stub repositories, no firmware or database writes.
require('reflect-metadata');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID, randomBytes } = require('node:crypto');
const { once } = require('node:events');
const { connect } = require('mqtt');
const { ConfigService } = require('@nestjs/config');
const { Logger } = require('@nestjs/common');
const { validateEnvironment } = require('../dist/config/environment');
const { MqttService } = require('../dist/shared/infrastructure/mqtt/mqtt.service');
const ROOT = path.resolve(__dirname, '..');
const config = { ...require('dotenv').parse(fs.readFileSync(path.join(ROOT, '.env'))), ...process.env };
function check(value, code) { if (!value) throw new Error(code); }
function bounded(promise) {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('SMOKE_TIMEOUT')), 10000);
  })]).finally(() => clearTimeout(timer));
}
async function run() {
  for (const key of ['MQTT_TEST_NODE_ID', 'MQTT_TEST_PASSWORD', 'MQTT_TEST_CERT_PATH', 'MQTT_TEST_KEY_PATH']) {
    check(config[key], 'MISSING_TEST_IDENTITY');
  }
  for (const key of ['MQTT_CA_PATH', 'MQTT_CERT_PATH', 'MQTT_KEY_PATH']) config[key] = path.resolve(ROOT, config[key]);
  Logger.overrideLogger(false);
  const service = new MqttService(new ConfigService(validateEnvironment({
    ...config, JWT_SECRET: randomBytes(32).toString('hex'), JWT_EXPIRES_IN: '3600s', MQTT_ENABLED: 'true', MQTT_CLIENT_ID: 'hu012-api-' + randomUUID(),
  })));
  let client;
  try {
    client = connect(config.MQTT_URL, {
      protocolVersion: 5, clean: true, reconnectPeriod: 0, connectTimeout: 8000, manualConnect: true,
      clientId: 'hu012-stub-' + randomUUID(), username: config.MQTT_TEST_NODE_ID,
      password: config.MQTT_TEST_PASSWORD, rejectUnauthorized: true, minVersion: 'TLSv1.2',
      ca: fs.readFileSync(config.MQTT_CA_PATH),
      cert: fs.readFileSync(path.resolve(ROOT, config.MQTT_TEST_CERT_PATH)),
      key: fs.readFileSync(path.resolve(ROOT, config.MQTT_TEST_KEY_PATH)),
    });
    client.on('error', () => {});
    const connected = bounded(once(client, 'connect'));
    client.connect();
    await connected;
    service.onModuleInit();
    const deadline = Date.now() + 10000;
    while (service.getConnectionStatus() !== 'up' && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    check(service.getConnectionStatus() === 'up', 'API_MQTT_UNAVAILABLE');

    const { ReceiveTelemetryUseCase } = require('../dist/modules/test-cases/application/receive-telemetry.use-case');
    const { TelemetryMqttConsumer } = require('../dist/modules/test-cases/infrastructure/mqtt/telemetry-mqtt.consumer');
    const topic = 'netguard/nodes/' + config.MQTT_TEST_NODE_ID + '/telemetry';
    const executionId = randomUUID(), testCaseId = randomUUID();
    const testCase = { id: testCaseId, auditId: 'hu012-smoke', sourceNodeId: config.MQTT_TEST_NODE_ID,
      targetId: 'stub-target', vector: 'CONNECTIVITY', expectedResult: 'BLOCKED' };
    const payload = { executionId, testCaseId, nodeId: testCase.sourceNodeId, auditId: testCase.auditId,
      sourceNodeId: testCase.sourceNodeId, targetId: testCase.targetId, vector: testCase.vector,
      timestamp: new Date().toISOString(), observedResult: 'ALLOWED', details: { protocol: 'TCP', latencyMs: 8 } };
    let complete;
    const received = new Promise(resolve => { complete = resolve; });
    const stored = [];
    const useCase = new ReceiveTelemetryUseCase(
      { findById: async id => id === executionId ? { executionId, testCaseId, nodeId: testCase.sourceNodeId, status: 'SENT' } : null },
      { findById: async id => id === testCaseId ? testCase : null },
      { findById: async id => id === testCase.sourceNodeId ? { nodeId: id } : null },
      { execute: async ({ event }) => { stored.push(event); complete(event); } }, { now: () => new Date() }, { execute: async () => {} });
    const consumer = new TelemetryMqttConsumer(service, useCase,
      { findAll: async () => [{ nodeId: testCase.sourceNodeId }] }, new ConfigService({ MQTT_ENABLED: true }));
    try {
      // Await actual SUBACK before publishing, exactly as a registered test node would.
      await service.subscribe(topic, consumer.onMessage);
      await client.publishAsync(topic, '{', { qos: 1, retain: false });
      await client.publishAsync(topic, JSON.stringify({ ...payload, nodeId: 'other-node' }), { qos: 1, retain: false });
      await client.publishAsync(topic, JSON.stringify(payload), { qos: 1, retain: false });
      const event = await bounded(received);
      check(stored.length === 1 && event.executionId === executionId && event.auditId === testCase.auditId
        && event.details.latencyMs === 8 && event.observedResult === 'ALLOWED'
        && event.timestamp instanceof Date && event.receivedAt instanceof Date, 'INVALID_TELEMETRY');
      console.log('PASS HU-012: node stub -> EMQX MQTT 5/mTLS -> existing transport -> telemetry consumer -> use case -> repository stub. Invalid messages rejected.');
    } finally {
      await consumer.onModuleDestroy();
      await service.unsubscribe(topic);
    }
  } finally {
    if (client) { await client.endAsync(true); }
    await service.onModuleDestroy();
  }
}
run().catch(() => { console.error('FAIL HU-012 MQTT smoke (check broker, certificates and test identity; details suppressed).'); process.exitCode = 1; });
