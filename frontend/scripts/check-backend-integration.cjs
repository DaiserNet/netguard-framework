/* Run only against an isolated test database/broker. See INTEGRACION_BACKEND.md. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const mqtt = require('mqtt');
const ts = require('typescript');
const { once } = require('node:events');
if (process.env.NETGUARD_TEST_LAB !== '1')
  throw new Error(
    'This test creates laboratory data. Set NETGUARD_TEST_LAB=1 for an isolated environment.',
  );
const base = process.env.NETGUARD_TEST_API || 'http://backend:3000/api/v1';
const certDir = process.env.NETGUARD_TEST_CERT_DIR || '/test-context/certs';
const nodeId = process.env.MQTT_TEST_NODE_ID;
const source = fs.readFileSync(
  path.join(__dirname, '../src/app/features/edge/edge-policy.ts'),
  'utf8',
);
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const policy = {};
new Function('exports', compiled)(policy);
let token;
let client;
let ws;
let heartbeat;
const frames = [];
const commands = [];
const checks = [];
async function request(route, body, method = body ? 'POST' : 'GET') {
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  if (body) headers['Content-Type'] = 'application/json';
  const response = await fetch(base + route, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok)
    throw new Error(`${method} ${route}: HTTP ${response.status} ${await response.text()}`);
  return response.json();
}
async function until(read, accept, label) {
  const deadline = Date.now() + 15000;
  do {
    const value = await read();
    if (accept(value)) return value;
    await new Promise((r) => setTimeout(r, 150));
  } while (Date.now() < deadline);
  throw new Error(`Timeout: ${label}`);
}
function publish(suffix, payload) {
  return client.publishAsync(`netguard/nodes/${nodeId}/${suffix}`, JSON.stringify(payload), {
    qos: 1,
    retain: false,
  });
}
function pass(name) {
  checks.push(name);
  console.log('PASS: ' + name);
}
async function main() {
  const login = await request('/auth/login', {
    username: 'smoke-bootstrap',
    password: process.env.NETGUARD_SMOKE_OPERATOR_PASSWORD,
  });
  token = login.access_token ?? login.accessToken;
  assert(token);
  pass('login del operador con access_token');
  const health = await request('/health');
  assert.equal(health.services.database, 'up');
  assert.equal(health.services.mqtt, 'up');
  pass('PostgreSQL y MQTT reales disponibles');
  ws = new WebSocket(base.replace(/^http/, 'ws').replace(/\/api\/v1$/, '/ws'));
  await once(ws, 'open');
  ws.addEventListener('message', (event) => frames.push(JSON.parse(event.data)));
  client = mqtt.connect(process.env.MQTT_URL, {
    username: nodeId,
    password: process.env.MQTT_TEST_PASSWORD,
    clientId: nodeId + '-frontend-check',
    ca: fs.readFileSync(path.join(certDir, 'ca.crt')),
    cert: fs.readFileSync(path.join(certDir, 'test-node.crt')),
    key: fs.readFileSync(path.join(certDir, 'test-node.key')),
    rejectUnauthorized: true,
    reconnectPeriod: 0,
  });
  client.on('error', () => {});
  await once(client, 'connect');
  await client.subscribeAsync(`netguard/nodes/${nodeId}/command`, { qos: 1 });
  client.on('message', (_topic, payload) => commands.push(JSON.parse(payload.toString())));
  const suffix = Date.now();
  const auditId = `frontend-check-${suffix}`;
  const segmentId = `lab-${suffix}`;
  const targetId = `asset-${suffix}`;
  await request('/topology/segments', { id: segmentId, name: segmentId, cidr: '10.88.0.0/24' });
  await request('/topology/assets', {
    id: targetId,
    name: 'Frontend integration target',
    type: 'SERVER',
    ip: '10.88.0.53',
    segmentId,
  });
  const node = await request('/nodes/register', {
    nodeId,
    nodeType: 'ORANGE_PI',
    firmwareVersion: 'frontend-contract-check',
    ipAddress: '10.88.0.2',
    logicalSegment: segmentId,
  });
  assert.equal(node.nodeType, 'ORANGE_PI');
  assert(node.capabilities.includes('PCAP'));
  const beat = () =>
    publish('heartbeat', { nodeId, status: 'ACTIVE', timestamp: new Date().toISOString() });
  await beat();
  heartbeat = setInterval(() => void beat().catch(() => {}), 5000);
  const graph = await request('/topology');
  assert(graph.nodes.some((n) => n.kind === 'ASSET' && n.resourceId === targetId));
  pass('registro Orange Pi y topologia HTTP');
  for (const vector of policy.EDGE_VECTORS) {
    const draft = {
      auditId,
      nodeId,
      targetId,
      vector,
      expectedResult: 'ALLOWED',
      port: policy.VECTOR_RULES[vector].port,
      ports: '22,80,443',
      timeoutMs: 5000,
      domain: 'netguard.lab',
      recordType: 'A',
      tlsHostname: 'netguard.lab',
      verifyCertificate: true,
      durationSeconds: 1,
      maxPackets: 10,
      pcapFilter: 'tcp',
      interface: 'eth0',
      snaplen: 65535,
    };
    const active = await request('/nodes/' + nodeId);
    const command = policy.buildEdgeCommand(draft, active);
    const testCase = await request('/test-cases', {
      auditId,
      sourceNodeId: nodeId,
      targetId,
      vector,
      protocol: policy.VECTOR_RULES[vector].protocol,
      port: command.port ?? policy.VECTOR_RULES[vector].port,
      expectedResult: 'ALLOWED',
    });
    const dispatch = await request(`/test-cases/${testCase.id}/execute`, command);
    const received = await until(
      async () => commands.find((c) => c.executionId === dispatch.executionId),
      Boolean,
      'MQTT command',
    );
    assert.equal(received.vector, vector);
    assert.equal(received.nodeId, nodeId);
    assert.equal(received.testCaseId, testCase.id);
    for (const status of ['RECEIVED', 'RUNNING']) {
      await publish('result', {
        executionId: dispatch.executionId,
        nodeId,
        vector,
        status,
        timestamp: new Date().toISOString(),
      });
      await until(
        () => request('/audits/executions/' + dispatch.executionId),
        (value) => value.status === status,
        status,
      );
    }
    let evidence;
    if (vector === 'PCAP') {
      const bytes = Buffer.alloc(24);
      bytes.set([0xd4, 0xc3, 0xb2, 0xa1, 2, 0, 4, 0]);
      bytes.writeUInt32LE(65535, 16);
      bytes.writeUInt32LE(1, 20);
      const hash = createHash('sha256').update(bytes).digest('hex');
      const form = new FormData();
      form.append('file', new Blob([bytes], { type: 'application/vnd.tcpdump.pcap' }), 'qa.pcap');
      form.append('executionId', dispatch.executionId);
      form.append('nodeId', nodeId);
      form.append('sha256Hash', hash);
      const upload = await fetch(base + '/evidence/pcap', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: form,
      });
      assert.equal(upload.status, 201);
      evidence = await upload.json();
      assert.equal(evidence.sha256Hash, hash);
      const download = await fetch(base + '/evidence/pcap/' + evidence.id + '/download', {
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(download.status, 200);
      const saved = Buffer.from(await download.arrayBuffer());
      assert.equal(createHash('sha256').update(saved).digest('hex'), hash);
      assert.equal(download.headers.get('x-checksum-sha256'), hash);
    }
    const metrics =
      vector === 'DNS_CHECK'
        ? {
            dnsDetails: {
              queryDomain: 'netguard.lab',
              responseCode: 'NOERROR',
              resolvedIps: ['10.88.0.53'],
            },
          }
        : vector === 'TLS_CHECK'
          ? { tlsDetails: { hostname: 'netguard.lab', tlsVersion: 'TLSv1.3' } }
          : vector === 'PCAP'
            ? { pcapEvidence: { evidenceId: evidence.id } }
            : {
                portObservations: [
                  { port: 80, status: 'OPEN', observedResult: 'ALLOWED', durationMs: 7 },
                ],
              };
    await publish('telemetry', {
      executionId: dispatch.executionId,
      nodeId,
      targetId,
      vector,
      timestamp: new Date().toISOString(),
      status: 'SUCCESS',
      observedResult: 'ALLOWED',
      durationMs: 7,
      diagnostic: 'LAB_CONTRACT_CHECK',
      metrics,
    });
    const execution = await until(
      () => request('/audits/executions/' + dispatch.executionId),
      (value) => value.status === 'COMPLETED' && value.verdict === 'PASS',
      'evaluated execution',
    );
    assert.equal(execution.vector, vector);
    assert.equal(execution.nodeMetadata.nodeType, 'ORANGE_PI');
    if (vector === 'DNS_CHECK')
      assert.equal(execution.telemetrySummary.dnsDetails.responseCode, 'NOERROR');
    if (vector === 'TLS_CHECK')
      assert.equal(execution.telemetrySummary.tlsDetails.tlsVersion, 'TLSv1.3');
    if (vector === 'PCAP') assert.equal(execution.pcapEvidences[0].id, evidence.id);
    await until(
      async () => frames,
      (values) =>
        values.some(
          (frame) =>
            frame.event === 'audit.evaluated' && frame.data.executionId === dispatch.executionId,
        ),
      'WebSocket audit.evaluated',
    );
    pass(
      `${vector}: frontend policy -> REST -> MQTT -> progreso -> telemetria -> PASS y WebSocket`,
    );
  }
  const history = await request('/audits/history?auditId=' + auditId + '&limit=50');
  assert.equal(history.length, 6);
  const detail = await request('/audits/' + auditId);
  assert.equal(detail.cases.length, 6);
  assert(
    detail.cases.every(
      (c) => c.id && c.latestExecution.executionId && c.latestExecution.evaluation === 'PASS',
    ),
  );
  pass('historial y detalle con identificadores persistidos');
  console.log(
    JSON.stringify({
      checks: checks.length,
      vectors: policy.EDGE_VECTORS,
      physicalProbe: false,
      auditId,
    }),
  );
}
main()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    clearInterval(heartbeat);
    ws?.close();
    if (client) await client.endAsync(true);
  });
