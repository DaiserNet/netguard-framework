// Broker smoke test: transport probes only, no business schema, persistence or payload logging.
// Run mqtt:setup, start EMQX, build, then verify:mqtt. Requires a disposable test-node identity.
require('reflect-metadata');
const fs = require('node:fs');
const path = require('node:path');
const tls = require('node:tls');
const net = require('node:net');
const { randomBytes, X509Certificate } = require('node:crypto');
const { connect } = require('mqtt');
const { ROOT, localPath, checkNodeId, opensslRunner, readPair, removeScratch } = require('./generate-dev-certs.cjs');
const WAIT = 10000;
const clients = new Set();
let phase = 'configuration';
const failure = (code) => Object.assign(new Error(code), { code });
function check(value, code = 'ASSERTION_FAILED') { if (!value) throw failure(code); }
function bounded(promise, milliseconds = WAIT) {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => {
    timer = setTimeout(() => reject(failure('SMOKE_TIMEOUT')), milliseconds);
  })]).finally(() => clearTimeout(timer));
}
function observe(emitter, install, start) {
  return bounded(new Promise((resolve, reject) => {
    const bindings = [];
    const on = (event, fn) => { emitter.on(event, fn); bindings.push([event, fn]); };
    const finish = (error, value) => {
      for (const [event, fn] of bindings) emitter.removeListener(event, fn);
      if (error) reject(error); else resolve(value);
    };
    install(on, finish);
    try { start?.(); } catch (error) { finish(error); }
  }));
}
async function closeClient(client) {
  if (!client) return;
  try { await bounded(client.endAsync(true), 1500); }
  finally { client.stream?.destroy(); clients.delete(client); }
}
async function mqttConnect(url, options) {
  const client = connect(url, { protocolVersion: 5, clean: true, reconnectPeriod: 0, reconnectOnConnackError: false,
    resubscribe: false, queueQoSZero: false, connectTimeout: 8000, keepalive: 10,
    clientId: 'hu004-probe-' + randomBytes(10).toString('hex'), ...options, manualConnect: true });
  clients.add(client);
  client.on('error', () => {}); // Late socket errors must not become unhandled events.
  try {
    await observe(client, (on, finish) => {
      on('connect', (packet) => packet.reasonCode === 0 ? finish() : finish(failure('UNEXPECTED_CONNACK')));
      on('error', (error) => finish(error));
      on('close', () => finish(failure('CLOSED_WITHOUT_REASON')));
    }, () => client.connect());
    return client;
  } catch (error) {
    await closeClient(client);
    throw error;
  }
}
async function rejectedConnection(url, options, allowed) {
  let client;
  try {
    client = await mqttConnect(url, options);
  } catch (error) {
    if (!allowed(error)) {
      const safeCode = (value) => {
        if (typeof value === 'string' &&
            value.length > 0 && value.length <= 120 &&
            !/[^A-Z0-9_\/]/.test(value)) {
          return value;
        }
        if (Number.isInteger(value) && value >= 0 && value <= 255) {
          return value;
        }
        return null;
      };

      console.error('REJECTION_DIAGNOSTIC ' + JSON.stringify({
        phase,
        code: safeCode(error?.code),
        reasonCode: safeCode(error?.reasonCode),
        causeCode: safeCode(error?.cause?.code),
      }));

      throw failure('REJECTION_NOT_PROVEN');
    }
    return;
  }

  await closeClient(client);
  throw failure('UNEXPECTED_ACCEPT');
}
async function subscribe(client, topic) {
  const grants = await bounded(client.subscribeAsync(topic, { qos: 1 }));
  check(grants.length === 1 && grants[0].topic === topic && grants[0].qos === 1, 'UNEXPECTED_SUBACK');
}
async function exchange(publish, installReceiver, topic) {
  const payload = randomBytes(32);
  let finish;
  const received = new Promise((resolve) => { finish = resolve; });
  const remove = await installReceiver((actualTopic, bytes) => {
    if (actualTopic === topic && Buffer.from(bytes).equals(payload)) finish();
  });
  try {
    await bounded(Promise.all([publish(payload), received]));
  } finally { await remove(); }
}
async function deniedAction(url, options, command, topic, publishOptions = {}) {
  const client = await mqttConnect(url, options); // Fresh successful CONNACK before each ACL negative.
  try {
    await observe(client, (on, finish) => {
      on('packetreceive', (packet) => {
        if (packet.cmd === 'disconnect') {
          finish(packet.reasonCode === 0x87 ? undefined : failure('UNEXPECTED_DISCONNECT'));
        } else if ((command === 'subscribe' && packet.cmd === 'suback') ||
                   (command === 'publish' && ['puback', 'pubrec'].includes(packet.cmd))) {
          const codes = packet.cmd === 'suback' ? packet.granted : [packet.reasonCode || 0];
          finish(codes.length === 1 && codes[0] === 0x87 ? undefined : failure('ACL_NOT_DENIED'));
        }
      });
      on('close', () => finish(failure('CLOSED_WITHOUT_REASON')));
      on('error', () => finish(failure('ACL_REJECTION_NOT_PROVEN')));
    }, () => {
      if (command === 'subscribe') client.subscribe(topic, { qos: 1 }, () => {});
      else client.publish(topic, randomBytes(32), { qos: 1, retain: false, ...publishOptions }, () => {});
    });
  } finally { await closeClient(client); }
}
async function tlsDetails(host, port, options) {
  const socket = tls.connect({ host, port, ...options });
  socket.on('error', () => {});
  try {
    return await observe(socket, (on, finish) => {
      on('secureConnect', () => {
        if (!socket.authorized || !['TLSv1.2', 'TLSv1.3'].includes(socket.getProtocol())) return finish(failure('TLS_NOT_VERIFIED'));
        finish(undefined, { protocol: socket.getProtocol(), cipher: socket.getCipher().standardName });
      });
      on('error', (error) => finish(error));
      on('close', () => finish(failure('CLOSED_WITHOUT_REASON')));
    });
  } finally { socket.destroy(); }
}
async function rejectPlaintext(host, port) {
  // Same TLS endpoint, not an arbitrary closed port. No password is sent in cleartext.
  const socket = net.connect({ host, port });
  let sent = false;
  socket.on('error', () => {});
  try {
    await observe(socket, (on, finish) => {
      on('connect', () => {
        const id = Buffer.from('hu004-plaintext');
        const packet = Buffer.concat([Buffer.from([0x10, 13 + id.length, 0, 4, 77, 81, 84, 84, 5, 2, 0, 10, 0, 0, id.length]), id]);
        socket.write(packet, () => { sent = true; });
      });
      on('data', (bytes) => finish(bytes[0] === 0x15 ? undefined : failure('PLAINTEXT_NOT_REJECTED')));
      // An active peer close AFTER TCP establishment and CONNECT write is transport rejection.
      // Refused/unreachable endpoints and silent timeouts are never accepted.
      on('close', () => finish(sent ? undefined : failure('PLAINTEXT_REJECTION_NOT_PROVEN')));
      on('error', (error) => finish(sent && error.code === 'ECONNRESET' ? undefined : error));
    });
  } finally { socket.destroy(); }
}
function negativeCertificates(config, directory) {
  const run = opensslRunner();
  const key = path.join(directory, 'probe.key');
  const rogue = path.join(directory, 'rogue.crt');
  const unknown = 'unknown-' + randomBytes(8).toString('hex');
  const csr = path.join(directory, 'probe.csr');
  const signed = path.join(directory, 'unknown.crt');
  const ext = path.join(directory, 'client.ext');
  run(['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-sha256', '-days', '1', '-subj', '/CN=' + unknown,
    '-addext', 'basicConstraints=critical,CA:FALSE', '-addext', 'extendedKeyUsage=clientAuth', '-keyout', key, '-out', rogue]);
  run(['req', '-new', '-key', key, '-subj', '/CN=' + unknown, '-out', csr]);
  fs.writeFileSync(ext, 'basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=clientAuth\n', { mode: 0o600 });
  run(['x509', '-req', '-in', csr, '-CA', config.MQTT_CA_PATH, '-CAkey', path.join(path.dirname(config.MQTT_CA_PATH), 'ca.key'),
    '-set_serial', '0x' + randomBytes(16).toString('hex'), '-days', '1', '-sha256', '-extfile', ext, '-out', signed]);
  fs.chmodSync(key, 0o600);
  readPair(signed, key, unknown, new X509Certificate(fs.readFileSync(config.MQTT_CA_PATH)), '1.3.6.1.5.5.7.3.2');
  return { key: fs.readFileSync(key), rogue: fs.readFileSync(rogue), signed: fs.readFileSync(signed), unknown };
}
async function run() {
  const config = { ...require('dotenv').parse(fs.readFileSync(localPath(ROOT, '.env'))), ...process.env };
  for (const key of ['MQTT_URL', 'MQTT_CA_PATH', 'MQTT_CERT_PATH', 'MQTT_KEY_PATH', 'MQTT_USERNAME', 'MQTT_PASSWORD',
    'MQTT_TEST_NODE_ID', 'MQTT_TEST_PASSWORD', 'MQTT_TEST_CERT_PATH', 'MQTT_TEST_KEY_PATH']) check(config[key]?.trim(), 'MISSING_CONFIG');
  check(config.MQTT_USERNAME === 'netguard-api', 'INVALID_API_IDENTITY');
  checkNodeId(config.MQTT_TEST_NODE_ID);
  check(config.MQTT_PASSWORD !== config.MQTT_TEST_PASSWORD, 'IDENTITY_PASSWORDS_MUST_DIFFER');
  for (const key of ['MQTT_CA_PATH', 'MQTT_CERT_PATH', 'MQTT_KEY_PATH', 'MQTT_TEST_CERT_PATH', 'MQTT_TEST_KEY_PATH']) {
    config[key] = localPath(ROOT, config[key]);
  }
  const url = new URL(config.MQTT_URL);
  check(url.protocol === 'mqtts:' && url.hostname && !url.username && !url.password && !url.search && !url.hash &&
    ['', '/'].includes(url.pathname), 'INVALID_MQTT_URL');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const port = Number(url.port || 8883);
  const common = { ca: fs.readFileSync(config.MQTT_CA_PATH), rejectUnauthorized: true, minVersion: 'TLSv1.2',
    ...(net.isIP(host) ? {} : { servername: host }) };
  const api = { ...common, cert: fs.readFileSync(config.MQTT_CERT_PATH), key: fs.readFileSync(config.MQTT_KEY_PATH),
    username: config.MQTT_USERNAME, password: config.MQTT_PASSWORD };
  const node = { ...common, cert: fs.readFileSync(config.MQTT_TEST_CERT_PATH), key: fs.readFileSync(config.MQTT_TEST_KEY_PATH),
    username: config.MQTT_TEST_NODE_ID, password: config.MQTT_TEST_PASSWORD };
  const ca = new X509Certificate(common.ca);
  readPair(config.MQTT_CERT_PATH, config.MQTT_KEY_PATH, 'netguard-api', ca, '1.3.6.1.5.5.7.3.2');
  readPair(config.MQTT_TEST_CERT_PATH, config.MQTT_TEST_KEY_PATH, config.MQTT_TEST_NODE_ID, ca, '1.3.6.1.5.5.7.3.2');
  const { ConfigService } = require('@nestjs/config');
  const { Logger } = require('@nestjs/common');
  const { validateEnvironment } = require('../dist/config/environment');
  const { MqttService } = require('../dist/shared/infrastructure/mqtt/mqtt.service');
  check(typeof MqttService.prototype.publish === 'function' && typeof MqttService.prototype.subscribe === 'function', 'BUILD_REQUIRED');
  Logger.overrideLogger(false);
  // Only the transport adapter is instantiated: no HTTP, Prisma or domain modules.
  const adapterClientId = 'hu004-adapter-' + randomBytes(10).toString('hex');
  const service = new MqttService(new ConfigService(validateEnvironment({ ...config, JWT_SECRET: randomBytes(32).toString('hex'), JWT_EXPIRES_IN: '3600s', NODE_ENV: 'test', MQTT_ENABLED: 'true',
    DATABASE_URL: config.DATABASE_URL || 'postgresql://unused:unused@localhost/unused',
    MQTT_CLIENT_ID: adapterClientId })));
  let testNode;
  let scratch;
  try {
    phase = 'positive TLS verification';
    const details = await tlsDetails(host, port, api);
    console.log('PASS: verified ' + details.protocol + ' / ' + details.cipher + '.');
    phase = 'positive API and node authentication';
    const apiControl = await mqttConnect(config.MQTT_URL, api);
    await closeClient(apiControl);
    testNode = await mqttConnect(config.MQTT_URL, node);
    service.onModuleInit();
    const deadline = Date.now() + WAIT;
    while (service.getConnectionStatus() !== 'up' && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 50));
    check(service.getConnectionStatus() === 'up', 'ADAPTER_CONNECT_TIMEOUT');
    const own = 'netguard/nodes/' + config.MQTT_TEST_NODE_ID + '/';
    const receiveNode = (handler) => {
      testNode.on('message', handler);
      return () => testNode.removeListener('message', handler);
    };
    phase = 'positive adapter command delivery';
    await subscribe(testNode, own + 'command');
    await exchange((bytes) => service.publish(own + 'command', bytes), receiveNode, own + 'command');
    for (const kind of ['telemetry', 'result', 'error']) {
      phase = 'positive adapter ' + kind + ' receipt';
      await exchange((bytes) => bounded(testNode.publishAsync(own + kind, bytes, { qos: 1, retain: false })),
        async (handler) => { await service.subscribe(own + kind, handler); return () => service.unsubscribe(own + kind); }, own + kind);
    }
    console.log('PASS: compiled backend adapter published command and received telemetry/result/error probe bytes.');
    phase = 'positive certificate-bound client ID isolation';
    const collision = await mqttConnect(config.MQTT_URL, { ...node, clientId: adapterClientId });
    try {
      const until = Date.now() + 500;
      while (Date.now() < until) {
        check(service.getConnectionStatus() === 'up', 'BACKEND_EVICTED_BY_NODE_CLIENT_ID');
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      await exchange((bytes) => service.publish(own + 'command', bytes), receiveNode, own + 'command');
      console.log('PASS: node using the backend client ID did not evict the adapter; command exchange remained healthy.');
    } finally { await closeClient(collision); }
    phase = 'negative certificate fixtures';
    scratch = fs.mkdtempSync(path.join(localPath(ROOT, 'certs'), '.mqtt-smoke-'));
    fs.chmodSync(scratch, 0o700);
    const bad = negativeCertificates(config, scratch);
    const authDenied = (error) => [0x86, 0x87].includes(error.reasonCode ?? error.code);
        const tlsDenied = (error) => [
      'ERR_SSL_TLSV13_ALERT_CERTIFICATE_REQUIRED',
      'ERR_SSL_TLSV1_ALERT_UNKNOWN_CA',
      'ERR_SSL_TLSV1_ALERT_ACCESS_DENIED',
      'ERR_SSL_SSLV3_ALERT_HANDSHAKE_FAILURE',
      'ERR_SSL_SSL/TLS_ALERT_HANDSHAKE_FAILURE',
      'ERR_SSL_SSLV3_ALERT_BAD_CERTIFICATE',
      'ERR_SSL_SSL/TLS_ALERT_BAD_CERTIFICATE',
      'ERR_SSL_SSLV3_ALERT_CERTIFICATE_UNKNOWN',
      'ERR_SSL_SSL/TLS_ALERT_CERTIFICATE_UNKNOWN',
    ].includes(error.code);
    const untrusted = (error) => ['SELF_SIGNED_CERT_IN_CHAIN', 'DEPTH_ZERO_SELF_SIGNED_CERT', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
      'UNABLE_TO_GET_ISSUER_CERT_LOCALLY', 'CERT_SIGNATURE_FAILURE'].includes(error.code);
    const cases = [
      ['missing client certificate', { ...api, cert: undefined, key: undefined }, tlsDenied],
      ['untrusted client certificate', { ...api, cert: bad.rogue, key: bad.key }, tlsDenied],
      ['wrong API password', { ...api, password: randomBytes(32).toString('hex') }, authDenied],
      ['missing API password', { ...api, password: undefined }, authDenied],
      ['wrong node password', { ...node, password: randomBytes(32).toString('hex') }, authDenied],
      ['unknown signed identity', { ...node, cert: bad.signed, key: bad.key, username: bad.unknown }, authDenied],
      ['node certificate with backend credentials', { ...node, username: api.username, password: api.password }, authDenied],
      ['wrong trusted CA', { ...api, ca: bad.rogue }, untrusted],
      ['wrong broker hostname', { ...api, servername: 'wrong-' + randomBytes(8).toString('hex') + '.invalid' },
        (error) => error.code === 'ERR_TLS_CERT_ALTNAME_INVALID'],
    ];
    for (const [name, options, accepted] of cases) {
      phase = 'negative ' + name;
      await rejectedConnection(config.MQTT_URL, options, accepted);
      console.log('PASS: rejected ' + name + ' with explicit TLS/MQTT evidence.');
    }
    phase = 'negative plaintext MQTT on verified TLS endpoint';
    await rejectPlaintext(host, port);
    console.log('PASS: plaintext CONNECT actively rejected by the verified TLS endpoint.');
    const other = 'netguard/nodes/hu004-other-' + randomBytes(8).toString('hex') + '/';
    const aclCases = [
      ['node cross-node publish', node, 'publish', other + 'telemetry'],
      ['node cross-node subscribe', node, 'subscribe', other + 'command'],
      ['node wrong publish direction', node, 'publish', own + 'command'],
      ['node wrong subscribe direction', node, 'subscribe', own + 'telemetry'],
      ['node wildcard filter', node, 'subscribe', 'netguard/nodes/+/command'],
      ['backend wrong publish direction', api, 'publish', own + 'telemetry'],
      ['backend wrong subscribe direction', api, 'subscribe', own + 'command'],
      ['backend broad filter', api, 'subscribe', 'netguard/nodes/#'],
      ['backend QoS zero command', api, 'publish', own + 'command', { qos: 0 }],
      ['backend QoS two command', api, 'publish', own + 'command', { qos: 2 }],
      ['backend retained command', api, 'publish', own + 'command', { retain: true }],
      ['spoofed username cannot gain backend ACL', { ...node, username: api.username }, 'publish', own + 'command'],
    ];
    // CN substitution should allow the node password despite a spoofed CONNECT username,
    // but must still restrict the connection to the node's own permissions.
    phase = 'positive CN identity binding control';
    const spoof = await mqttConnect(config.MQTT_URL, { ...node, username: api.username });
    try {
      await exchange((bytes) => bounded(spoof.publishAsync(own + 'telemetry', bytes, { qos: 1, retain: false })),
        async (handler) => { await service.subscribe(own + 'telemetry', handler); return () => service.unsubscribe(own + 'telemetry'); }, own + 'telemetry');
    } finally { await closeClient(spoof); }
    for (const [name, options, command, topic, publishOptions] of aclCases) {
      phase = 'negative ACL: ' + name;
      await deniedAction(config.MQTT_URL, options, command, topic, publishOptions);
      console.log('PASS: ' + name + ' denied with MQTT reason 0x87.');
    }
    phase = 'final positive control';
    await exchange((bytes) => service.publish(own + 'command', bytes), receiveNode, own + 'command');
    console.log('PASS: final positive control; MQTT transport smoke checks complete.');
  } finally {
    await Promise.allSettled([...clients].map(closeClient));
    try { await bounded(service.onModuleDestroy(), 8000); }
    finally { if (scratch) removeScratch(localPath(ROOT, 'certs'), scratch); }
  }
}
module.exports = { bounded, mqttConnect, rejectedConnection, deniedAction, rejectPlaintext, tlsDetails, closeClient };
if (require.main === module) {
  run().catch((error) => {
    const code = typeof error.code === 'string' && /^[A-Z0-9_]+$/.test(error.code) ? error.code : 'CHECK_FAILED';
    console.error('FAIL: ' + phase + '; ' + code + '. Timeouts, unreachable endpoints and unclassified closes do not prove rejection.');
    process.exitCode = 1;
  });
}
