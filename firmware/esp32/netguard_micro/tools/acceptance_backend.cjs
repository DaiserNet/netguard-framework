#!/usr/bin/env node
/* Physical firmware acceptance against an existing real backend.
 * Dependencies come from --backend; secrets are read there and never exported.
 * Commands with no execution row are explicitly firmware-component tests.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const net = require('node:net');
const { createRequire } = require('node:module');
const { spawn } = require('node:child_process');
const readline = require('node:readline');
const args = process.argv.slice(2);
function option(name, fallback) {
  const i = args.indexOf('--'+name);
  return i < 0 ? fallback : args[i+1];
}
const backend = path.resolve(option('backend', ''));
const out = path.resolve(option('out', 'tests/out/acceptance'));
const host = option('host', '192.168.50.252');
const port = Number(option('mqtt-port', '8885'));
const python = option('python', '/home/josel/.espressif/tools/python/v6.1/venv/bin/python');
if (!fs.existsSync(path.join(backend, '.env'))) throw Error('--backend must contain the real backend .env');
const load = createRequire(path.join(backend, 'package.json'));
const cfg = load('dotenv').parse(fs.readFileSync(path.join(backend, '.env')));
const mqtt = load('mqtt');
const WebSocket = load('ws');
const { PrismaPg } = load('@prisma/adapter-pg');
const generated = ['dist/generated/prisma/client.js', 'dist/src/generated/prisma/client.js']
  .map(p => path.join(backend, p)).find(fs.existsSync);
const { PrismaClient } = require(generated);
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: cfg.DATABASE_URL }) });
const node = cfg.MQTT_TEST_NODE_ID;
const prefix = `netguard/nodes/${node}/`;
const base = `http://${host}:3000/api/v1`;
const runId = 'firmware-acceptance-'+crypto.randomUUID().slice(0, 8);
const version = fs.readFileSync(path.join(__dirname, '../CMakeLists.txt'), 'utf8').match(/PROJECT_VER\s+"([^"]+)"/)[1];
fs.mkdirSync(out, { recursive: true });
let token, apiClient, ws, serial, backlog;
let firstExecution, firstSnapshot, firstCommand;
const messages = [], events = [], serialLines = [], checks = [], commands = [], executions = [];
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
function must(value, message) { if (!value) throw Error(message); }
function append(name, value) { fs.appendFileSync(path.join(out, name), JSON.stringify(value)+'\n'); }
async function until(fn, timeout=22000) {
  const end = Date.now()+timeout;
  while (Date.now() < end) {
    const result = await fn();
    if (result) return result;
    await sleep(100);
  }
  throw Error('Deadline exceeded: '+fn.toString().slice(0, 160));
}
async function test(name, stories, fn, mode='physical') {
  const startedAt = new Date().toISOString();
  try {
    const result = await fn();
    const check = { name, stories, mode, startedAt, pass: result?.pass ?? true, details: result };
    checks.push(check); append('checks.jsonl', check);
    console.log(JSON.stringify({ name, pass: check.pass }));
    return result;
  } catch (error) {
    const check = { name, stories, mode, startedAt, pass: false, error: error.message };
    checks.push(check); append('checks.jsonl', check);
    console.log(JSON.stringify({ name, pass: false, error: error.message }));
    return null;
  }
}
async function http(method, endpoint, body, authenticated=true) {
  const response = await fetch(base+endpoint, {
    method, headers: { 'content-type': 'application/json', ...(authenticated && token ? { authorization: 'Bearer '+token } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(8000),
  });
  return { status: response.status, body: await response.json() };
}
async function api(method, endpoint, body) {
  const response = await http(method, endpoint, body);
  must(response.status >= 200 && response.status < 300, `HTTP ${response.status} ${endpoint}: ${JSON.stringify(response.body)}`);
  return response.body;
}
const readPem = name => fs.readFileSync(path.resolve(backend, cfg[name]));
function tlsOptions(device=false) {
  return {
    protocolVersion: 5, clientId: 'acceptance-'+crypto.randomUUID().slice(0, 12),
    username: device ? node : cfg.MQTT_USERNAME,
    password: device ? cfg.MQTT_TEST_PASSWORD : cfg.MQTT_PASSWORD,
    ca: readPem('MQTT_CA_PATH'),
    cert: readPem(device ? 'MQTT_TEST_CERT_PATH' : 'MQTT_CERT_PATH'),
    key: readPem(device ? 'MQTT_TEST_KEY_PATH' : 'MQTT_KEY_PATH'),
    rejectUnauthorized: true, reconnectPeriod: 0, connectTimeout: 3500,
  };
}
function latestHeartbeat() { return messages.findLast(m => m.topic === prefix+'heartbeat'); }
async function reset(seconds=.15) {
  const mark = Date.now();
  serial.stdin.write(JSON.stringify({ action: seconds > 1 ? 'hold' : 'reset', seconds })+'\n');
  await until(() => serialLines.find(x => x.kind === 'reset' && x.at >= mark), 3000);
  if (seconds > 1) await sleep(seconds*1000);
  await until(() => messages.find(m => m.at >= mark+seconds*1000 && m.topic === prefix+'heartbeat' &&
    m.body.firmwareVersion === version && m.body.status === 'ACTIVE' && m.body.uptimeMs < 30000), 35000);
}
async function ready() {
  await until(() => {
    const beat = latestHeartbeat();
    return beat?.body.status === 'ACTIVE' && beat.body.firmwareVersion === version && Date.now()-beat.at < 7000;
  }, 35000);
  const current = await api('GET', '/nodes/'+node);
  if (current.status !== 'ACTIVE') {
    append('diagnostics.jsonl', { kind: 'backend-state-drift-before-test', at: Date.now(), node: current, heartbeat: latestHeartbeat() });
    await reset(); // Cleanup for the next independent test, never evidence of heartbeat recovery.
  }
}
function terminal(body) {
  return body.executionStatus === 'COMPLETED' || ['COMPLETED', 'SUCCESS', 'REFUSED', 'TIMEOUT', 'UNREACHABLE', 'ERROR'].includes(body.status);
}
async function telemetry(id, after=0) {
  return until(() => messages.find(m => m.at >= after && m.topic === prefix+'telemetry' && m.body.executionId === id && terminal(m.body)), 25000);
}
async function createCase(expected='ALLOWED', targetPort=8088, vector='CONNECTIVITY', audit=runId) {
  return api('POST', '/test-cases', { auditId: audit, sourceNodeId: node, targetId: runId+'-host',
    protocol: 'TCP', port: targetPort, vector, expectedResult: expected });
}
async function physicalCase(label, expected, targetPort, vector='CONNECTIVITY') {
  await ready();
  const definition = await createCase(expected, targetPort, vector);
  const mark = Date.now();
  const dispatch = await api('POST', `/test-cases/${definition.id}/execute`, { nodeId: node, timeoutMs: 5000 });
  commands.push({ mode: 'real-backend-dispatch', at: mark, body: dispatch.command });
  const observed = await telemetry(dispatch.executionId, mark);
  const dbStates = new Set([dispatch.status]);
  const saved = await until(async () => {
    const row = await api('GET', '/test-cases/executions/'+dispatch.executionId);
    dbStates.add(row.status);
    return ['COMPLETED', 'ERROR'].includes(row.status) && row;
  });
  await sleep(1300);
  const current = await api('GET', '/nodes/'+node);
  const raw = messages.filter(m => m.topic === prefix+'telemetry' && m.body.executionId === dispatch.executionId);
  const phases = [...new Set(raw.map(m => m.body.executionStatus ?? m.body.status))];
  const result = { label, definition, dispatch, observed: observed.body, saved, node: current,
    phases, databaseStatesObserved: [...dbStates],
    completionEvent: events.find(e => e.body.event === 'execution:completed' && e.body.data.executionId === dispatch.executionId),
    pass: saved.status === (observed.body.status === 'ERROR' ? 'ERROR' : 'COMPLETED') && current.status === 'ACTIVE' };
  executions.push(result); append('executions.jsonl', result);
  if (!firstExecution && vector === 'CONNECTIVITY') {
    firstExecution = dispatch.executionId;
    firstCommand = dispatch.command;
    firstSnapshot = await snapshot(firstExecution);
  }
  return result;
}
async function snapshot(id) {
  return db.testExecution.findUnique({ where: { executionId: id }, include: { telemetryEvents: true, auditEvidence: true } });
}
const digest = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
function command(overrides={}) {
  return { command: 'RUN_AUDIT', executionId: crypto.randomUUID(), testCaseId: crypto.randomUUID(), auditId: runId+'-component',
    nodeId: node, targetId: runId+'-host', targetIp: host, protocol: 'TCP', port: 8088,
    vector: 'CONNECTIVITY', parameters: { timeoutMs: 5000 }, timestamp: new Date().toISOString(), ...overrides };
}
async function direct(body, options={}) {
  const mark = Date.now();
  commands.push({ mode: 'firmware-component-via-real-broker-no-execution-row', at: mark, body });
  await apiClient.publishAsync(prefix+'command', JSON.stringify(body), { qos: 1, ...options });
  return telemetry(body.executionId, mark);
}
function probeCount(id) { return serialLines.filter(x => x.line?.includes('NG_TCP:') && x.line.includes('exec='+id+' ')).length; }
async function startBacklog() {
  backlog = spawn(python, ['-u', '-c',
    `import socket,time\ns=socket.socket();s.setsockopt(socket.SOL_SOCKET,socket.SO_REUSEADDR,1);s.bind((${JSON.stringify(host)},6553));s.listen(0);c=socket.create_connection((${JSON.stringify(host)},6553));print('ready',flush=True);time.sleep(90)`]);
  await new Promise((resolve, reject) => {
    backlog.stdout.once('data', b => String(b).includes('ready') ? resolve() : reject(Error('Backlog fixture failed')));
    backlog.once('exit', code => code && reject(Error('Backlog fixture exited '+code)));
    backlog.once('error', reject);
  });
}
function stopBacklog() { if (backlog) { backlog.kill(); backlog = null; } }
async function childExit(child) {
  return new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', code => code === 0 ? resolve() : reject(Error('Child process exited '+code)));
  });
}
async function rejectedConnection(options) {
  let client;
  try { client = await mqtt.connectAsync(`mqtts://${host}:${port}`, options); return { pass: false, connected: true }; }
  catch (error) { return { pass: true, rejected: error.message }; }
  finally { if (client) await client.endAsync(true); }
}

async function transport(initial) {
  await test('mqtt_invalid_client_certificate', ['HU-004'], () => rejectedConnection({
    ...tlsOptions(true),
    cert: fs.readFileSync(path.join(__dirname, '../secrets/server.untrusted.crt')),
    key: fs.readFileSync(path.join(__dirname, '../secrets/server.untrusted.key')),
  }), 'controlled-client');
  await test('fragmented_command_above_receive_buffer', ['HU-004', 'HU-008', 'HU-009'], async () => {
    await ready(); const c = command({ padding: 'x'.repeat(1200) }); const bytes = Buffer.byteLength(JSON.stringify(c));
    must(bytes > 1024 && bytes <= 2048, 'Fixture does not straddle buffer boundary');
    const result = await direct(c); await sleep(100);
    must(result.body.observedResult === 'ALLOWED' && probeCount(c.executionId) === 1, 'Fragmented command truncated, lost or executed twice');
    return { bytes, telemetry: result, probes: probeCount(c.executionId) };
  }, 'physical-component-via-real-broker');
  for (const kind of ['oversized', 'duplicate-keys', 'wrong-node']) await test('reject_'+kind, ['HU-004', 'HU-008', 'HU-017'], async () => {
    await ready(); const c = command(); let payload = JSON.stringify(c);
    if (kind === 'oversized') payload = JSON.stringify({ ...c, padding: 'x'.repeat(2200) });
    if (kind === 'duplicate-keys') payload = payload.replace('"port":8088', '"port":8088,"port":80');
    if (kind === 'wrong-node') payload = JSON.stringify({ ...c, nodeId: 'not-this-node' });
    const mark = Date.now();
    await apiClient.publishAsync(prefix+'command', payload, { qos: 1 });
    const rejection = await until(() => serialLines.find(x => x.at >= mark &&
      (kind === 'oversized' ? x.line?.includes('Mensaje rechazado topic/retain/tamano') : x.line?.includes('Comando rechazado: INVALID_SCHEMA'))), 7000);
    must(probeCount(c.executionId) === 0, 'Rejected packet opened a socket');
    return { bytes: Buffer.byteLength(payload), executionId: c.executionId, rejection, probes: probeCount(c.executionId) };
  }, 'physical-negative-via-real-broker');
  await ready();
  return { runId, firmwareVersion: version, mode: 'transport-boundaries', initial, final: await api('GET', '/nodes/'+node) };
}

async function apiContracts(initial) {
  await api('POST', '/topology/segments', { id: runId, name: runId, cidr: '192.168.50.0/24' });
  await api('POST', '/topology/assets', { id: runId+'-host', name: runId+'-host', type: 'SERVER', ip: host, segmentId: runId });
  const valid = { auditId: runId, sourceNodeId: node, targetId: runId+'-host', protocol: 'TCP', port: 8088,
    vector: 'CONNECTIVITY', expectedResult: 'ALLOWED' };
  for (const [label, changes] of [
    ['unknown_source', { sourceNodeId: runId+'-missing-node' }],
    ['unknown_target', { targetId: runId+'-missing-target' }],
    ['port_zero', { port: 0 }], ['port_overflow', { port: 65536 }],
  ]) await test('case_rejects_'+label, ['HU-007', 'HU-017'], async () => {
    const response = await http('POST', '/test-cases', { ...valid, ...changes });
    return { pass: [400, 404, 422].includes(response.status), response };
  }, 'real-backend');
  await test('case_preserves_policy_metadata', ['HU-007'], async () => {
    const saved = await api('POST', '/test-cases', valid);
    const after = await api('GET', '/test-cases/'+saved.id);
    must(Object.keys(valid).every(key => after[key] === valid[key]), 'Case metadata changed');
    return { saved, readBack: after };
  }, 'real-backend');
  let graph;
  await test('topology_contains_physical_node_and_target', ['HU-006'], async () => {
    graph = await api('GET', '/topology');
    must(graph.nodes.some(n => n.resourceId === node) && graph.nodes.some(n => n.resourceId === valid.targetId) && Array.isArray(graph.edges), 'Physical node, asset or links missing from topology');
    return { physicalNode: graph.nodes.find(n => n.resourceId === node), target: graph.nodes.find(n => n.resourceId === valid.targetId), edgeCount: graph.edges.length };
  }, 'real-backend');
  await test('topology_exposes_node_last_activity', ['HU-005', 'HU-006'], async () => {
    const row = graph?.nodes.find(n => n.resourceId === node);
    return { pass: Boolean(row?.lastActivityAt || row?.lastSeen), node: row, expected: 'lastActivityAt or equivalent' };
  }, 'real-backend');
  await test('audit_list_supports_pagination', ['HU-016'], async () => {
    const response = await http('GET', '/audits?page=1&limit=1');
    const rows = Array.isArray(response.body) ? response.body : response.body.items ?? response.body.data;
    return { pass: response.status === 200 && Array.isArray(rows) && rows.length <= 1,
      status: response.status, shape: Array.isArray(response.body) ? 'unpaginated-array' : Object.keys(response.body),
      error: response.status >= 400 ? response.body : undefined };
  }, 'real-backend');
  const baselineFile = option('baseline-results', '');
  if (baselineFile) await test('realtime_reports_execution_progress', ['HU-008', 'HU-015'], async () => {
    const prior = JSON.parse(fs.readFileSync(baselineFile, 'utf8'));
    const types = [...new Set(prior.events.map(e => e.body.event))];
    const namedStates = { 'execution:dispatched': 'SENT', 'execution:received': 'RECEIVED', 'execution:running': 'RUNNING' };
    const dataStates = [...new Set(prior.events.flatMap(e => [e.body.data?.status, e.body.data?.state, namedStates[e.body.event]]).filter(Boolean))];
    return { pass: ['SENT', 'RECEIVED', 'RUNNING'].every(s => dataStates.includes(s)),
      eventTypes: types, statesInEvents: dataStates,
      physicalDevicePhases: prior.executions.map(e => ({ executionId: e.saved.executionId, phases: e.phases })) };
  }, 'real-backend-events-from-physical-run');
  return { runId, firmwareVersion: version, mode: 'backend-api-contracts', initial, final: await api('GET', '/nodes/'+node) };
}

async function integrity(initial) {
  const baseline = JSON.parse(fs.readFileSync(option('baseline-results', ''), 'utf8'));
  const original = baseline.executions.find(x => x.saved.status === 'COMPLETED');
  must(original, 'No original physical evidence supplied');
  const before = await snapshot(original.saved.executionId);
  await api('POST', '/topology/segments', { id: runId, name: runId, cidr: '192.168.50.0/24' });
  await api('POST', '/topology/assets', { id: runId+'-host', name: runId+'-host', type: 'SERVER', ip: host, segmentId: runId });
  await test('execution_read_requires_authentication', ['HU-018'], async () => {
    const execution = await http('GET', '/test-cases/executions/'+original.saved.executionId, undefined, false);
    const cases = await http('GET', '/test-cases', undefined, false);
    return { pass: execution.status === 401 && cases.status === 401, executionReadStatus: execution.status, caseListStatus: cases.status };
  }, 'real-backend');
  let concurrentResults = [];
  await test('backend_concurrent_reservation', ['HU-005', 'HU-008'], async () => {
    await ready(); await startBacklog();
    try {
      const cases = [await createCase('BLOCKED', 6553), await createCase('BLOCKED', 6553)];
      const responses = await Promise.all(cases.map(c => http('POST', `/test-cases/${c.id}/execute`, { nodeId: node, timeoutMs: 5000 })));
      for (const response of responses.filter(x => x.status === 201)) {
        const dispatch = response.body; const measured = await telemetry(dispatch.executionId);
        const saved = await until(async () => {
          const row = await api('GET', '/test-cases/executions/'+dispatch.executionId);
          return ['COMPLETED', 'ERROR'].includes(row.status) && row;
        });
        const result = { mode: 'physical-concurrent-backend-order', dispatch, measured, saved };
        concurrentResults.push(result); append('concurrent-executions.jsonl', result);
      }
      return { pass: responses.filter(x => x.status === 201).length === 1 && responses.filter(x => x.status === 409).length === 1,
        responseStatuses: responses.map(x => x.status), physicalResults: concurrentResults };
    } finally { stopBacklog(); }
  });
  await test('firmware_serializes_concurrent_orders', ['HU-005', 'HU-008'], async () => {
    must(concurrentResults.length > 0, 'No accepted concurrent orders');
    const windows = concurrentResults.map(x => {
      const running = messages.find(m => m.body.executionId === x.dispatch.executionId && m.body.status === 'RUNNING');
      must(running, 'Missing physical RUNNING');
      return { id: x.dispatch.executionId, start: Date.parse(running.body.timestamp), end: Date.parse(x.measured.body.timestamp), probes: probeCount(x.dispatch.executionId) };
    }).sort((a, b) => a.start-b.start);
    must(windows.every((w, i) => w.probes === 1 && (!i || w.start >= windows[i-1].end)), 'Concurrent socket work or duplicate probes');
    return { windows };
  });
  await ready();
  const controlled = [];
  let fixture;
  try {
    fixture = await mqtt.connectAsync(`mqtts://${host}:${port}`, tlsOptions(true));
    fixture.on('error', e => append('diagnostics.jsonl', { kind: 'controlled-client', error: e.message }));
    const definition = await createCase('ALLOWED', 8088, 'CONNECTIVITY', 'controlled-not-physical-'+runId);
    const mark = Date.now(); serial.stdin.write('{"action":"hold","seconds":30}\n');
    await until(() => serialLines.find(x => x.kind === 'reset' && x.at >= mark), 3000);
    // Remove the stopped physical connection before sending controlled negatives.
    await childExit(spawn('docker', ['exec', 'netguard-hu005-mqtt', 'emqx', 'ctl', 'clients', 'kick', node], { stdio: 'ignore' }));
    const dispatch = await api('POST', `/test-cases/${definition.id}/execute`, { nodeId: node });
    controlled.push(dispatch.executionId);
    const payload = { executionId: dispatch.executionId, nodeId: node, targetId: definition.targetId,
      status: 'SUCCESS', observedResult: 'ALLOWED', durationMs: 1, timestamp: new Date().toISOString(),
      testFixture: 'CONTROLLED CORRELATION NEGATIVE; NOT A PHYSICAL MEASUREMENT' };
    await test('telemetry_rejects_wrong_node', ['HU-012'], async () => {
      await fixture.publishAsync(prefix+'telemetry', JSON.stringify({ ...payload, nodeId: 'not-the-command-node' }), { qos: 1 });
      await sleep(800); const row = await snapshot(dispatch.executionId);
      return { pass: row.status === 'SENT' && row.telemetryEvents.length === 0, executionId: row.executionId, status: row.status, telemetryCount: row.telemetryEvents.length };
    }, 'controlled-negative-ESP-held-reset');
    await test('telemetry_rejects_unknown_execution', ['HU-012'], async () => {
      const unknown = crypto.randomUUID();
      await fixture.publishAsync(prefix+'telemetry', JSON.stringify({ ...payload, executionId: unknown }), { qos: 1 });
      await sleep(500); const row = await snapshot(unknown);
      return { pass: row === null, executionId: unknown, stored: Boolean(row) };
    }, 'controlled-negative-ESP-held-reset');
    await test('telemetry_rejects_wrong_target', ['HU-012'], async () => {
      const sent = { ...payload, targetId: runId+'-WRONG-TARGET' };
      await fixture.publishAsync(prefix+'telemetry', JSON.stringify(sent), { qos: 1 });
      await sleep(800); const row = await snapshot(dispatch.executionId);
      return { pass: row.telemetryEvents.length === 0 && row.status === 'SENT', sent,
        executionId: row.executionId, status: row.status, telemetryCount: row.telemetryEvents.length,
        storedTarget: row.telemetryEvents[0]?.targetId, storedRawTarget: row.telemetryEvents[0]?.details?.raw?.targetId };
    }, 'controlled-negative-ESP-held-reset');
    // A second controlled execution tests malformed evidence without a physical probe.
    const second = await createCase('ALLOWED', 8088, 'CONNECTIVITY', 'controlled-not-physical-'+runId);
    const sent = await http('POST', `/test-cases/${second.id}/execute`, { nodeId: node });
    if (sent.status === 201) {
      controlled.push(sent.body.executionId);
      const incomplete = { ...payload, executionId: sent.body.executionId }; delete incomplete.timestamp;
      await fixture.publishAsync(prefix+'telemetry', JSON.stringify(incomplete), { qos: 1 });
      await sleep(1000); const row = await snapshot(sent.body.executionId);
      await test('incomplete_telemetry_not_persisted_as_pass', ['HU-012', 'HU-014'], async () => ({
        pass: row.telemetryEvents.length === 0 && row.evaluation !== 'PASS', executionId: row.executionId,
        status: row.status, evaluation: row.evaluation, telemetryCount: row.telemetryEvents.length,
      }), 'controlled-negative-ESP-held-reset');
      await test('incomplete_execution_reaches_error', ['HU-014'], async () => {
        let after = row;
        const deadline = Date.now()+6500;
        while (after.status !== 'ERROR' && Date.now() < deadline) { await sleep(250); after = await snapshot(row.executionId); }
        return { pass: after.status === 'ERROR', executionId: after.executionId, actual: after.status, expected: 'ERROR' };
      }, 'controlled-negative-ESP-held-reset');
    }
  } finally {
    if (fixture) await fixture.endAsync(true);
    await reset();
  }
  await test('controlled_negatives_did_not_run_on_esp', ['HU-012'], async () => ({
    pass: controlled.every(id => probeCount(id) === 0), controlledExecutionIds: controlled,
    physicalProbeCounts: controlled.map(id => probeCount(id)),
  }), 'controlled-fixture-isolation');
  const restartPid = Number(option('restart-pid', '0'));
  if (restartPid) await test('backend_restart_preserves_physical_evidence', ['HU-002', 'HU-013', 'HU-016'], async () => {
    const entry = ['dist/main.js', 'dist/src/main.js'].map(p => path.join(backend, p)).find(fs.existsSync);
    must(entry, 'Compiled backend entry point missing; refusing to stop the server');
    must(fs.realpathSync(`/proc/${restartPid}/cwd`) === fs.realpathSync(backend), 'Refusing to stop an unrelated backend process');
    process.kill(restartPid, 'SIGTERM');
    await until(() => { try { process.kill(restartPid, 0); return false; } catch { return true; } }, 12000);
    const log = fs.openSync(path.join(out, 'backend-restarted.log'), 'a');
    const child = spawn(process.execPath, [entry], { cwd: backend, detached: true, stdio: ['ignore', log, log] });
    child.unref(); fs.closeSync(log); fs.writeFileSync(path.join(out, 'backend.pid'), String(child.pid));
    await until(async () => { try { return (await api('GET', '/health')).status === 'ok'; } catch { return false; } }, 35000);
    const after = await snapshot(original.saved.executionId);
    const detail = await api('GET', '/audits/'+original.definition.auditId);
    must(digest(after) === digest(before), 'Original physical evidence changed after backend restart');
    return { executionId: original.saved.executionId, beforeHash: digest(before), afterHash: digest(after), backendPid: child.pid, detail };
  }, 'real-backend-restart-physical-evidence');
  await ready();
  return { runId, firmwareVersion: version, mode: 'integrity-and-concurrency', initial, final: await api('GET', '/nodes/'+node) };
}

async function main() {
  const auth = await http('POST', '/auth/login', { username: cfg.OPERATOR_USERNAME, password: cfg.OPERATOR_PASSWORD }, false);
  must(auth.status === 200 && auth.body.access_token, 'Operator login failed'); token = auth.body.access_token;
  apiClient = await mqtt.connectAsync(`mqtts://${host}:${port}`, { ...tlsOptions(), reconnectPeriod: 2000 });
  const subscribe = () => apiClient.subscribe([prefix+'heartbeat', prefix+'telemetry'], { qos: 1 });
  apiClient.on('connect', subscribe);
  await apiClient.subscribeAsync([prefix+'heartbeat', prefix+'telemetry'], { qos: 1 });
  apiClient.on('message', (topic, payload, packet) => {
    let body; try { body = JSON.parse(payload); } catch { return; }
    const message = { at: Date.now(), topic, qos: packet.qos, retain: packet.retain, body };
    messages.push(message); append('mqtt.jsonl', message);
  });
  apiClient.on('error', e => append('diagnostics.jsonl', { kind: 'observer', error: e.message }));
  ws = new WebSocket(`ws://${host}:3000/ws`);
  ws.on('message', bytes => { const event = { at: Date.now(), body: JSON.parse(bytes) }; events.push(event); append('ws.jsonl', event); });
  ws.on('error', e => append('diagnostics.jsonl', { kind: 'websocket', error: e.message }));
  if (args.includes('--api-only')) return apiContracts(await api('GET', '/nodes/'+node));
  serial = spawn(python, [path.join(__dirname, 'serial_session.py'), '--port', option('serial', '/dev/ttyUSB0'),
    '--out', path.join(out, 'serial.log'), '--seconds', '800']);
  readline.createInterface({ input: serial.stdout }).on('line', line => {
    try { const event = JSON.parse(line); serialLines.push(event); append('serial-events.jsonl', event); } catch { /* partial diagnostic */ }
  });
  serial.stderr.on('data', b => append('diagnostics.jsonl', { kind: 'serial', error: String(b) }));
  serial.on('error', e => append('diagnostics.jsonl', { kind: 'serial-start', error: e.message }));
  serial.stdin.on('error', e => append('diagnostics.jsonl', { kind: 'serial-control', error: e.message }));
  await until(() => serialLines.some(x => x.kind === 'ready'), 5000);
  await ready();
  const initial = await api('GET', '/nodes/'+node);
  fs.writeFileSync(path.join(out, 'initial-node.json'), JSON.stringify(initial, null, 2));
  if (args.includes('--transport-only')) return transport(initial);
  if (args.includes('--integrity-only')) return integrity(initial);
  await test('services_real', ['HU-002'], async () => {
    const health = await api('GET', '/health');
    must(['backend', 'database', 'mqtt'].every(k => health.services[k] === 'up'), 'A real service is down');
    return health;
  }, 'real-backend');
  await test('physical_registration', ['HU-003'], async () => {
    const rows = await api('GET', '/nodes');
    must(rows.filter(x => x.nodeId === node).length === 1, 'Duplicate or missing physical node');
    must(initial.firmwareVersion === version && initial.ip === '192.168.50.251' && initial.logicalSegment, 'Wrong physical metadata');
    return initial;
  });
  await test('periodic_presence', ['HU-005'], async () => {
    const mark = Date.now();
    await until(() => messages.filter(m => m.at >= mark && m.topic === prefix+'heartbeat').length >= 3, 20000);
    const beats = messages.filter(m => m.at >= mark && m.topic === prefix+'heartbeat').slice(0, 3);
    const intervals = beats.slice(1).map((m, i) => (m.at-beats[i].at)/1000);
    must(intervals.every(v => v >= 3 && v <= 5.5), 'Heartbeat intervals: '+intervals);
    must(beats.every(x => x.qos === 1 && !x.retain && x.body.firmwareVersion === version), 'Wrong heartbeat QoS/retain/version');
    return { beats, intervals };
  });
  await test('registration_reboot_and_identity', ['HU-003', 'HU-005'], async () => {
    await reset();
    const after = await api('GET', '/nodes/'+node);
    const rows = await api('GET', '/nodes');
    must(after.nodeId === initial.nodeId && after.registeredAt === initial.registeredAt && rows.filter(x => x.nodeId === node).length === 1, 'Reboot changed identity or duplicated registration');
    return { before: initial, after };
  });
  await test('mqtt_bad_password', ['HU-004'], () => rejectedConnection({ ...tlsOptions(true), password: crypto.randomUUID() }), 'controlled-client');
  await test('mqtt_missing_client_certificate', ['HU-004'], () => {
    const opts = tlsOptions(true); delete opts.cert; delete opts.key; return rejectedConnection(opts);
  }, 'controlled-client');
  await test('mqtt_untrusted_server_ca', ['HU-004'], () => {
    const wrong = path.join(__dirname, '../secrets/server.untrusted.crt');
    return rejectedConnection({ ...tlsOptions(true), ca: fs.readFileSync(wrong) });
  }, 'controlled-client');
  await test('mqtt_plaintext_rejected', ['HU-004'], () => new Promise(resolve => {
    const socket = net.connect({ host, port }); let response = Buffer.alloc(0);
    socket.setTimeout(2500); socket.on('connect', () => socket.write(Buffer.from([0x10, 0x10, 0, 4, 0x4d, 0x51, 0x54, 0x54, 4, 2, 0, 10, 0, 4, 0x74, 0x65, 0x73, 0x74])));
    socket.on('data', b => { response = Buffer.concat([response, b]); });
    socket.on('timeout', () => socket.destroy()); socket.on('error', () => {});
    socket.on('close', () => resolve({ pass: response[0] !== 0x20, acceptedMqttConnack: response[0] === 0x20, responseBytes: response.length }));
  }), 'controlled-client');
  await test('mqtt_topic_acl', ['HU-004', 'HU-017'], async () => {
    const client = await mqtt.connectAsync(`mqtts://${host}:${port}`, tlsOptions(true));
    try {
      const own = await client.subscribeAsync(prefix+'command', { qos: 1 });
      must(own.some(x => x.qos === 1), 'Positive own-topic control failed');
      const denied = await Promise.race([
        new Promise(resolve => {
          client.once('close', () => resolve(true));
          client.subscribe('netguard/nodes/not-this-node/command', { qos: 1 }, (err, granted) => resolve(Boolean(err) || granted?.some(x => x.qos >= 128)));
        }), sleep(3500).then(() => false),
      ]);
      return { pass: Boolean(denied), ownTopicGranted: true, foreignTopicDenied: denied };
    } finally { await client.endAsync(true); }
  }, 'controlled-client');
  await api('POST', '/topology/segments', { id: runId, name: runId, cidr: '192.168.50.0/24' });
  await api('POST', '/topology/assets', { id: runId+'-host', name: runId+'-host', type: 'SERVER', ip: host, segmentId: runId });
  await test('unauthenticated_protected_routes', ['HU-008', 'HU-018'], async () => {
    const paths = ['/nodes', '/nodes/'+node, '/audits']; const reads = [];
    for (const endpoint of paths) reads.push({ endpoint, status: (await http('GET', endpoint, undefined, false)).status });
    const denied = await http('POST', '/test-cases', { auditId: runId, sourceNodeId: node, targetId: runId+'-host', vector: 'CONNECTIVITY', protocol: 'TCP', port: 8088, expectedResult: 'ALLOWED' }, false);
    must(reads.every(x => x.status === 401) && denied.status === 401, 'A protected operation accepted no JWT');
    return { reads, createStatus: denied.status };
  }, 'real-backend');
  await test('topology_containment', ['HU-017'], async () => {
    const publicTarget = await http('POST', '/topology/assets', { id: runId+'-public', name: runId+'-public', type: 'SERVER', ip: '8.8.8.8', segmentId: runId });
    const outside = await http('POST', '/topology/assets', { id: runId+'-outside', name: runId+'-outside', type: 'SERVER', ip: '192.168.51.10', segmentId: runId });
    return { pass: [400, 422].includes(publicTarget.status) && [400, 422].includes(outside.status), publicTarget, privateOutsideDeclaredCidr: outside };
  }, 'real-backend');
  await test('tcp_allowed_and_persisted', ['HU-008', 'HU-009', 'HU-012', 'HU-013', 'HU-014', 'HU-015'], async () => {
    const r = await physicalCase('allowed', 'ALLOWED', 8088);
    must(r.observed.observedResult === 'ALLOWED' && r.saved.evaluation === 'PASS', 'Open port result incorrect');
    must(r.phases.join(',') === 'RECEIVED,RUNNING,COMPLETED', 'Physical execution phases missing');
    must(r.completionEvent, 'No real completion WebSocket event');
    return r;
  });
  await test('tcp_closed', ['HU-009', 'HU-012', 'HU-014'], async () => {
    const r = await physicalCase('closed', 'BLOCKED', 6553);
    must(r.observed.observedResult === 'BLOCKED' && r.saved.evaluation === 'PASS', 'Closed port classification incorrect');
    return r;
  });
  await test('tcp_timeout_500ms', ['HU-009', 'HU-012', 'HU-014'], async () => {
    await startBacklog();
    try {
      const r = await physicalCase('timeout', 'BLOCKED', 6553);
      must(r.observed.status === 'TIMEOUT' && r.observed.latencyMs >= 450 && r.observed.latencyMs <= 850 && r.saved.evaluation === 'PASS', 'Wrong physical timeout');
      return r;
    } finally { stopBacklog(); }
  });
  await test('exposed_port_policy_fail', ['HU-009', 'HU-013', 'HU-014'], async () => {
    const r = await physicalCase('expected-blocked-but-open', 'BLOCKED', 8088);
    must(r.observed.observedResult === 'ALLOWED' && r.saved.evaluation === 'FAIL', 'Policy breach was not FAIL');
    return r;
  });
  await test('reexecution_does_not_overwrite_evidence', ['HU-013', 'HU-016'], async () => {
    must(firstExecution, 'No first physical execution available');
    const after = await snapshot(firstExecution);
    must(digest(after) === digest(firstSnapshot), 'Original evidence changed');
    const detail = await api('GET', '/audits/'+runId);
    const report = await api('GET', '/audits/'+runId+'/report');
    return { originalHash: digest(firstSnapshot), afterHash: digest(after), executionId: firstExecution,
      evidenceCount: after.auditEvidence.length, telemetryCount: after.telemetryEvents.length, detail, report };
  }, 'real-backend-physical-evidence');
  await test('duplicate_command_no_second_probe', ['HU-008', 'HU-013'], async () => {
    await ready(); must(firstCommand, 'No original command'); const before = probeCount(firstCommand.executionId);
    await apiClient.publishAsync(prefix+'command', JSON.stringify(firstCommand), { qos: 1 }); await sleep(2200);
    must(probeCount(firstCommand.executionId) === before && before === 1, 'Duplicate command probed twice');
    return { executionId: firstCommand.executionId, probesBefore: before, probesAfter: probeCount(firstCommand.executionId) };
  }, 'physical-command-replay');
  await test('duplicate_survives_reboot', ['HU-003', 'HU-008', 'HU-013'], async () => {
    const before = probeCount(firstCommand.executionId); await reset();
    await apiClient.publishAsync(prefix+'command', JSON.stringify(firstCommand), { qos: 1 }); await sleep(1800);
    must(probeCount(firstCommand.executionId) === before, 'NVS deduplication lost after reboot');
    return { executionId: firstCommand.executionId, totalPhysicalProbes: before };
  }, 'physical-command-replay');
  await test('firmware_recon_explicit_ports', ['HU-010', 'HU-017'], async () => {
    await ready(); const c = command({ vector: 'RECONNAISSANCE', parameters: { timeoutMs: 5000, ports: [8088, 6553] } });
    const r = await direct(c); must(r.body.ports?.length === 2 && r.body.ports[0].observedResult === 'ALLOWED' && r.body.ports[1].observedResult === 'BLOCKED', 'Port observations incorrect');
    return { telemetry: r, executionRowExpected: false, pass: true };
  }, 'physical-component-via-real-broker');
  const invalid = [
    ['unauthorized_private_target', { targetIp: '192.168.50.253' }, 'UNAUTHORIZED_TARGET'],
    ['public_target', { targetIp: '8.8.8.8' }, 'UNAUTHORIZED_TARGET'],
    ['unauthorized_port', { port: 80 }, 'UNAUTHORIZED_TARGET'],
    ['stale_command', { timestamp: new Date(Date.now()-180000).toISOString() }, 'STALE_COMMAND'],
    ['future_command', { timestamp: new Date(Date.now()+600000).toISOString() }, 'STALE_COMMAND'],
    ['invalid_schema', { schemaVersion: '2.0' }, 'INVALID_SCHEMA'],
    ['empty_recon_list', { vector: 'RECONNAISSANCE', parameters: { timeoutMs: 5000, ports: [] } }, 'EXPLICIT_PORTS_REQUIRED'],
    ['duplicate_recon_ports', { vector: 'RECONNAISSANCE', parameters: { timeoutMs: 5000, ports: [8088, 8088] } }, 'EXPLICIT_PORTS_REQUIRED'],
  ];
  for (const [label, changes, reason] of invalid) await test(label, ['HU-008', 'HU-010', 'HU-017'], async () => {
    await ready(); const c = command(changes), r = await direct(c); await sleep(100);
    must(r.body.status === 'ERROR' && r.body.errorCode === reason && probeCount(c.executionId) === 0, 'Invalid command executed or wrong rejection');
    return { command: c, telemetry: r, physicalProbeCount: probeCount(c.executionId) };
  }, 'physical-negative-via-real-broker');
  await test('queue_bounded_and_single_worker', ['HU-005', 'HU-008', 'HU-017'], async () => {
    await ready(); await startBacklog();
    try {
      const batch = Array.from({ length: 10 }, () => command({ port: 6553 }));
      for (const c of batch) { commands.push({ mode: 'physical-burst-component', at: Date.now(), body: c }); await apiClient.publishAsync(prefix+'command', JSON.stringify(c), { qos: 1 }); }
      await until(() => batch.every(c => messages.some(m => m.body.executionId === c.executionId && terminal(m.body))), 35000);
      const results = batch.map(c => messages.find(m => m.body.executionId === c.executionId && terminal(m.body)).body);
      const rejected = results.filter(r => r.errorCode === 'COMMAND_QUEUE_FULL');
      const probes = serialLines.filter(x => batch.some(c => x.line?.includes('NG_TCP:') && x.line.includes('exec='+c.executionId+' ')));
      must(rejected.length > 0, 'Burst did not exercise queue rejection');
      must(batch.every(c => probeCount(c.executionId) <= 1), 'More than one probe per burst execution');
      const running = messages.filter(m => batch.some(c => c.executionId === m.body.executionId) && m.body.status === 'RUNNING');
      const windows = running.map(m => ({ id: m.body.executionId, start: Date.parse(m.body.timestamp),
        end: Date.parse(results.find(r => r.executionId === m.body.executionId).timestamp) })).sort((a, b) => a.start-b.start);
      must(windows.every((w, i) => !i || w.start >= windows[i-1].end), 'Firmware executions overlapped');
      return { commands: batch.length, rejected: rejected.length, results, probeCount: probes.length, executionWindows: windows };
    } finally { stopBacklog(); }
  }, 'physical-component-via-real-broker');
  await test('backend_recon_contract', ['HU-008', 'HU-010', 'HU-012'], async () => {
    const result = await physicalCase('backend-recon', 'ALLOWED', 8088, 'RECONNAISSANCE');
    const ports = result.dispatch.command.parameters?.ports;
    const supported = Array.isArray(ports) && ports.length > 0 && result.observed.ports?.length === ports.length && result.saved.status === 'COMPLETED';
    return { ...result, pass: Boolean(supported && result.node.status === 'ACTIVE'),
      blocker: supported ? undefined : 'RECON needs explicit parameters.ports and per-port ingestion; see captured command and result' };
  });
  await test('evidence_unchanged_after_component_tests', ['HU-013'], async () => {
    const after = await snapshot(firstExecution); must(digest(after) === digest(firstSnapshot), 'Original physical evidence changed');
    return { sha256: digest(after), executionId: firstExecution };
  }, 'real-backend-physical-evidence');
  await ready();
  const final = await api('GET', '/nodes/'+node);
  return { runId, firmwareVersion: version, initial, final };
}

let summary;
main().then(result => { summary = result; }).catch(error => {
  summary = { runId, firmwareVersion: version, fatal: error.message };
  console.error(error.message); process.exitCode = 1;
}).finally(async () => {
  stopBacklog();
  if (serial && serial.exitCode === null && !serial.killed) { serial.stdin.write('{"action":"stop"}\n'); await sleep(300); }
  if (apiClient) await apiClient.endAsync(true);
  if (ws) ws.close();
  await db.$disconnect();
  fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify({ ...summary, checks, executions, commands, messages, events,
    serialEvents: serialLines, notes: ['Tests never replace physical results with invented backend results.',
      'Firmware component commands use the real broker but do not claim backend ingestion without an execution row.'] }, null, 2));
  console.log(JSON.stringify({ runId, passed: checks.filter(c => c.pass).length, failed: checks.filter(c => !c.pass).length, fatal: summary?.fatal }));
  if (checks.some(c => !c.pass)) process.exitCode = 1;
});
