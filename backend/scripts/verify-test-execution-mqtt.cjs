// HU-008: real MQTT 5/mTLS transport with stub repositories, no firmware or database writes.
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
const { ExecuteTestCaseUseCase } = require('../dist/modules/test-cases/application/execute-test-case.use-case');
const { AuditStrategyRegistry } = require('../dist/modules/audits/application/strategies/audit-strategy.registry');
const { PersistedCaseCommandStrategy } = require('../dist/modules/audits/application/strategies/persisted-case-command.strategy');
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
    ...config, JWT_SECRET: randomBytes(32).toString('hex'), JWT_EXPIRES_IN: '3600s', MQTT_ENABLED: 'true', MQTT_CLIENT_ID: 'hu008-api-' + randomUUID(),
  })));
  let client;
  try {
    client = connect(config.MQTT_URL, {
      protocolVersion: 5, clean: true, reconnectPeriod: 0, connectTimeout: 8000, manualConnect: true,
      clientId: 'hu008-stub-' + randomUUID(), username: config.MQTT_TEST_NODE_ID,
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
    const topic = 'netguard/nodes/' + config.MQTT_TEST_NODE_ID + '/command';
    const grants = await client.subscribeAsync(topic, { qos: 1 });
    check(grants.length === 1 && grants[0].qos === 1, 'SUBSCRIPTION_REJECTED');
    const testCase = {
      id: randomUUID(), auditId: 'hu008-smoke', sourceNodeId: config.MQTT_TEST_NODE_ID,
      targetId: 'stub-target', vector: 'CONNECTIVITY', protocol: 'TCP', port: 443,
    };
    let record;
    const executions = {
      reserve: async (execution) => { record = execution; },
      markSent: async (_id, sentAt) => (record = { ...record, status: 'SENT', sentAt }),
      markError: async () => { throw new Error('DISPATCH_FAILED'); },
    };
    const useCase = new ExecuteTestCaseUseCase(
      { findById: async () => testCase },
      { findById: async () => ({ nodeId: testCase.sourceNodeId, status: 'ACTIVE' }) },
      executions, service,
      new AuditStrategyRegistry([new PersistedCaseCommandStrategy('CONNECTIVITY')]),
      { now: () => new Date() }, { execute: async () => {} },
    );
    const received = bounded(new Promise((resolve) => client.on('message', (actualTopic, bytes) => {
      if (actualTopic !== topic) return;
      try {
        const command = JSON.parse(bytes.toString());
        if (command.testCaseId === testCase.id) resolve(command);
      } catch { /* Ignore unrelated packets on the disposable test identity. */ }
    })));
    const [execution, command] = await Promise.all([useCase.execute(testCase.id), received]);
    check(execution.status === 'SENT' && execution.sentAt instanceof Date, 'INVALID_EXECUTION');
    check(command.executionId === execution.executionId && command.nodeId === testCase.sourceNodeId
      && command.targetId === 'stub-target' && command.parameters.protocol === 'TCP'
      && command.parameters.port === 443 && command.vector === 'CONNECTIVITY', 'INVALID_COMMAND');
    console.log('PASS HU-008: use case -> existing MQTT adapter -> EMQX TLS -> node stub; correlated command and SENT verified.');
  } finally {
    if (client) { await client.endAsync(true); }
    await service.onModuleDestroy();
  }
}
run().catch(() => { console.error('FAIL HU-008 MQTT smoke (check broker, certificates and test identity; details suppressed).'); process.exitCode = 1; });
