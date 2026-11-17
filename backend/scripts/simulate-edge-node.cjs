/**
 * NetGuard: Test Harness CLI reproducible para sondas NG-Edge (Orange Pi Zero 3 / arm64) - BE-08 / NE-79.
 *
 * Modos de operacion:
 * - Continuo (por defecto): registra la sonda ORANGE_PI, envia heartbeats periodicos por MQTTS TLS
 *   y escucha ordenes en `netguard/nodes/<nodeId>/command` ejecutando RECEIVED -> RUNNING -> PCAP -> TELEMETRY.
 * - `--once`: espera y procesa una sola orden RUN_AUDIT y finaliza con codigo 0.
 * - `--self-test`: autentica operador, asegura topologia, registra sonda ORANGE_PI, crea caso de prueba,
 *   despacha ejecucion, responde como sonda NG-Edge por MQTTS + HTTP multipart PCAP, y verifica
 *   trazabilidad en GET /api/v1/audits, GET /api/v1/audits/history, GET /api/v1/audits/executions/:id
 *   y descarga binaria con integridad SHA-256 en GET /api/v1/evidence/pcap/:id/download.
 */

'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const dotenv = require('dotenv');
const { connect } = require('mqtt');

const BACKEND_ROOT = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(BACKEND_ROOT, '..');
const CONTRACTS_DIR = path.join(REPO_ROOT, 'contracts');

dotenv.config({ path: path.join(BACKEND_ROOT, '.env') });

const EDGE_CAPABILITIES = [
  'CONNECTIVITY',
  'TCP_CONNECT',
  'TCP_PORT_CHECK',
  'LIMITED_RECON',
  'DNS_CHECK',
  'TLS_CHECK',
  'PCAP',
];

function loadAjvValidators() {
  let Ajv;
  let addFormats;
  try {
    Ajv = require(path.join(BACKEND_ROOT, 'node_modules', 'ajv'));
    addFormats = require(path.join(BACKEND_ROOT, 'node_modules', 'ajv-formats'));
  } catch {
    Ajv = require('ajv');
    addFormats = require('ajv-formats');
  }

  const ajv = new Ajv({ allErrors: true, strict: false });
  addFormats(ajv);

  const readSchema = (relPath) =>
    JSON.parse(fs.readFileSync(path.join(CONTRACTS_DIR, relPath), 'utf8'));

  return {
    validateHeartbeat: ajv.compile(readSchema('nodes/heartbeat.schema.json')),
    validateCommand: ajv.compile(readSchema('commands/audit-command.schema.json')),
    validateTelemetry: ajv.compile(readSchema('telemetry/telemetry.schema.json')),
  };
}

function printUsage() {
  console.log(`
NetGuard NG-Edge (Orange Pi Zero 3 / arm64) Test Harness CLI

Uso:
  node scripts/simulate-edge-node.cjs [opciones]

Opciones:
  --api-url <url>        URL base HTTP de la API (default: http://127.0.0.1:3000/api/v1)
  --mqtt-url <url>       URL MQTTS TLS del broker EMQX (default: mqtts://localhost:8883)
  --node-id <id>         Identificador de sonda solicitada
  --strict-node-id       No sobrescribir nodeId con el CN del certificado fallback
  --segment <id>         Segmento logico donde registrar la sonda
  --ip <ipv4>            IPv4 de la sonda simulada (default: 10.20.40.88)
  --firmware <ver>       Version de firmware NG-Edge (default: 2.0.0-edge)
  --arch <arch>          Arquitectura de hardware (default: arm64)
  --vector <V>           Vector para --self-test (default: PCAP)
  --vectors <V1,V2,...>  Lista separada por comas de vectores para --self-test
  --all-vectors          Ejecutar TCP_CONNECT,TCP_PORT_CHECK,LIMITED_RECON,DNS_CHECK,TLS_CHECK,PCAP en --self-test
  --heartbeat-ms <ms>    Intervalo entre heartbeats en modo continuo (default: 5000)
  --timeout-ms <ms>      Tiempo maximo de espera de orden/persistencia (default: 30000)
  --once                 Procesar una sola orden y salir
  --self-test            Ejecutar prueba E2E completa contra API y EMQX
  --api-user <user>      Usuario operador para login JWT (default: env OPERATOR_USERNAME o admin)
  --api-password <pass>  Contrasena operador para login JWT
  --cert <ruta>          Ruta al certificado cliente mTLS
  --key <ruta>           Ruta a la clave privada cliente mTLS
  --ca <ruta>            Ruta al certificado CA del broker
  --mqtt-password <pass> Contrasena MQTT del cliente EMQX
  --insecure             Permitir certificados TLS de servidor sin coincidencia de hostname
  --help                 Mostrar esta ayuda
`);
}

function parseArgs(argv) {
  const opts = {
    apiUrl: process.env.API_URL || 'http://127.0.0.1:3000/api/v1',
    mqttUrl: process.env.MQTT_URL || 'mqtts://localhost:8883',
    requestedNodeId: process.env.MQTT_EDGE_NODE_ID || null,
    explicitNodeId: false,
    strictNodeId: false,
    segment: process.env.EDGE_SEGMENT_ID || null,
    ipAddress: '10.20.40.88',
    firmwareVersion: '2.0.0-edge',
    architecture: 'arm64',
    vectors: ['PCAP'],
    heartbeatMs: 5000,
    timeoutMs: 30000,
    once: false,
    selfTest: false,
    apiUser: process.env.OPERATOR_USERNAME || 'admin',
    apiPassword: process.env.OPERATOR_PASSWORD || 'AdminNetGuard2026!',
    certPath: process.env.MQTT_EDGE_CERT_PATH || null,
    keyPath: process.env.MQTT_EDGE_KEY_PATH || null,
    caPath: process.env.MQTT_CA_PATH || 'certs/ca.crt',
    mqttPassword: process.env.MQTT_EDGE_PASSWORD || null,
    insecure: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const eqIndex = arg.indexOf('=');
    const flag = eqIndex >= 0 ? arg.slice(0, eqIndex) : arg;
    const nextValue = () => {
      if (eqIndex >= 0) {
        return arg.slice(eqIndex + 1);
      }
      if (i + 1 >= argv.length) {
        throw new Error(`Falta valor para la opcion ${flag}`);
      }
      i += 1;
      return argv[i];
    };

    switch (flag) {
      case '--help':
      case '-h':
        opts.help = true;
        break;
      case '--api-url':
        opts.apiUrl = nextValue().replace(/\/+$/, '');
        break;
      case '--mqtt-url':
        opts.mqttUrl = nextValue();
        break;
      case '--node-id':
        opts.requestedNodeId = nextValue();
        opts.explicitNodeId = true;
        break;
      case '--strict-node-id':
        opts.strictNodeId = true;
        break;
      case '--segment':
        opts.segment = nextValue();
        break;
      case '--ip':
        opts.ipAddress = nextValue();
        break;
      case '--firmware':
        opts.firmwareVersion = nextValue();
        break;
      case '--arch':
        opts.architecture = nextValue();
        break;
      case '--vector':
        opts.vectors = [nextValue().trim().toUpperCase()];
        break;
      case '--vectors':
        opts.vectors = nextValue()
          .split(',')
          .map((item) => item.trim().toUpperCase())
          .filter(Boolean);
        break;
      case '--all-vectors':
        opts.vectors = [
          'TCP_CONNECT',
          'TCP_PORT_CHECK',
          'LIMITED_RECON',
          'DNS_CHECK',
          'TLS_CHECK',
          'PCAP',
        ];
        break;
      case '--heartbeat-ms':
        opts.heartbeatMs = Math.max(500, Number.parseInt(nextValue(), 10) || 5000);
        break;
      case '--timeout-ms':
        opts.timeoutMs = Math.max(1000, Number.parseInt(nextValue(), 10) || 30000);
        break;
      case '--once':
        opts.once = true;
        break;
      case '--self-test':
        opts.selfTest = true;
        break;
      case '--api-user':
        opts.apiUser = nextValue();
        break;
      case '--api-password':
        opts.apiPassword = nextValue();
        break;
      case '--cert':
        opts.certPath = nextValue();
        break;
      case '--key':
        opts.keyPath = nextValue();
        break;
      case '--ca':
        opts.caPath = nextValue();
        break;
      case '--mqtt-password':
        opts.mqttPassword = nextValue();
        break;
      case '--insecure':
        opts.insecure = true;
        break;
      default:
        throw new Error(`Opcion desconocida: ${flag}`);
    }
  }

  opts.apiUrl = opts.apiUrl.replace(/\/+$/, '');
  return opts;
}

function resolveExistingPath(candidate) {
  if (!candidate) {
    return null;
  }
  const resolved = path.isAbsolute(candidate)
    ? candidate
    : path.resolve(BACKEND_ROOT, candidate);
  return fs.existsSync(resolved) ? resolved : null;
}

function extractCertCn(certBuffer) {
  try {
    const x509 = new crypto.X509Certificate(certBuffer);
    const match = x509.subject.match(/(?:^|\n|,)\s*CN=([^\n,]+)/);
    return match ? match[1].trim() : null;
  } catch {
    return null;
  }
}

function resolveMqttCredentials(opts) {
  const caPath = resolveExistingPath(opts.caPath) || resolveExistingPath('certs/ca.crt');
  if (!caPath) {
    throw new Error('No se encontro el certificado CA (certs/ca.crt). Ejecuta npm run mqtt:setup.');
  }

  let certPath = resolveExistingPath(opts.certPath);
  let keyPath = resolveExistingPath(opts.keyPath);
  let mqttPassword = opts.mqttPassword;

  if ((!certPath || !keyPath) && opts.requestedNodeId) {
    const dedicatedCert = resolveExistingPath(`certs/${opts.requestedNodeId}.crt`);
    const dedicatedKey = resolveExistingPath(`certs/${opts.requestedNodeId}.key`);
    if (dedicatedCert && dedicatedKey) {
      certPath = dedicatedCert;
      keyPath = dedicatedKey;
    }
  }

  let usedTestFallback = false;
  if (!certPath || !keyPath) {
    certPath = resolveExistingPath(process.env.MQTT_TEST_CERT_PATH || 'certs/test-node.crt');
    keyPath = resolveExistingPath(process.env.MQTT_TEST_KEY_PATH || 'certs/test-node.key');
    mqttPassword = mqttPassword || process.env.MQTT_TEST_PASSWORD || '';
    usedTestFallback = true;
  }

  if (!certPath || !keyPath) {
    throw new Error('No se encontraron certificados cliente mTLS validos en backend/certs/.');
  }

  const ca = fs.readFileSync(caPath);
  const cert = fs.readFileSync(certPath);
  const key = fs.readFileSync(keyPath);
  const certCn = extractCertCn(cert);

  let effectiveNodeId = opts.requestedNodeId || certCn || process.env.MQTT_TEST_NODE_ID || 'edge-opi-sim-01';
  if (usedTestFallback && certCn && effectiveNodeId !== certCn && !opts.strictNodeId) {
    console.log(
      `[EDGE-HARNESS] Usando identidad mTLS del certificado fallback CN=${certCn} como nodeId para cumplir ACL de EMQX`,
    );
    effectiveNodeId = certCn;
  }

  const mqttUsername = certCn || effectiveNodeId;
  return {
    nodeId: effectiveNodeId,
    mqttUsername,
    mqttPassword: mqttPassword || process.env.MQTT_TEST_PASSWORD || '',
    ca,
    cert,
    key,
    certPath,
  };
}

async function httpJson(url, options = {}) {
  const headers = { ...(options.headers || {}) };
  let body = options.body;
  if (body && typeof body === 'object' && !(body instanceof FormData) && !Buffer.isBuffer(body)) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(body);
  }

  const response = await fetch(url, {
    method: options.method || 'GET',
    headers,
    body,
  });

  const contentType = response.headers.get('content-type') || '';
  let parsed = null;
  if (contentType.includes('application/json')) {
    parsed = await response.json();
  } else {
    const text = await response.text();
    parsed = text ? { raw: text } : null;
  }

  if (!response.ok) {
    const detail = parsed ? JSON.stringify(parsed) : response.statusText;
    const err = new Error(`HTTP ${response.status} en ${options.method || 'GET'} ${url}: ${detail}`);
    err.status = response.status;
    err.payload = parsed;
    throw err;
  }

  return parsed;
}

async function loginOperator(apiUrl, username, password) {
  const result = await httpJson(`${apiUrl}/auth/login`, {
    method: 'POST',
    body: { username, password },
  });
  const token = result.access_token || result.accessToken;
  if (!token) {
    throw new Error('La respuesta de POST /auth/login no incluyo access_token.');
  }
  return token;
}

async function registerEdgeNode(apiUrl, nodeId, opts, logicalSegment) {
  return httpJson(`${apiUrl}/nodes/register`, {
    method: 'POST',
    body: {
      nodeId,
      nodeType: 'ORANGE_PI',
      architecture: opts.architecture,
      firmwareVersion: opts.firmwareVersion,
      ipAddress: opts.ipAddress,
      logicalSegment,
      capabilities: EDGE_CAPABILITIES,
    },
  });
}

function buildSyntheticPcapBuffer(executionId, command) {
  // Cabecera global estandar libpcap (24 bytes, magic 0xa1b2c3d4 little-endian)
  const globalHeader = Buffer.alloc(24);
  globalHeader.writeUInt32LE(0xa1b2c3d4, 0);
  globalHeader.writeUInt16LE(2, 4);
  globalHeader.writeUInt16LE(4, 6);
  globalHeader.writeInt32LE(0, 8);
  globalHeader.writeUInt32LE(0, 12);
  globalHeader.writeUInt32LE(65535, 16);
  globalHeader.writeUInt32LE(1, 20); // LINKTYPE_ETHERNET

  // Frame sintetico Ethernet (14) + IPv4 (20) + TCP (20) + marca ASCII (<= 32)
  const marker = Buffer.from(`NGEDGE:${String(executionId).slice(0, 18)}:${command.port || 80}`, 'ascii');
  const frameLen = 54 + marker.length;
  const frame = Buffer.alloc(frameLen);

  // Ethernet DST/SRC MAC + EtherType IPv4 (0x0800)
  frame.set([0x00, 0x11, 0x22, 0x33, 0x44, 0x55], 0);
  frame.set([0x66, 0x77, 0x88, 0x99, 0xaa, 0xbb], 6);
  frame.writeUInt16BE(0x0800, 12);

  // Cabecera IPv4 minima
  frame.writeUInt8(0x45, 14);
  frame.writeUInt16BE(20 + 20 + marker.length, 16);
  frame.writeUInt16BE(1, 18);
  frame.writeUInt8(64, 22);
  frame.writeUInt8(6, 23); // TCP
  frame.set([10, 20, 40, 88], 26);
  frame.set([10, 50, 20, 10], 30);

  // Cabecera TCP minima (srcPort 54321 -> dstPort command.port)
  frame.writeUInt16BE(54321, 34);
  frame.writeUInt16BE(Number(command.port || 8080), 36);
  frame.writeUInt32BE(1000, 38);
  frame.writeUInt32BE(2000, 42);
  frame.writeUInt8(0x50, 46); // data offset 5 words
  frame.writeUInt8(0x12, 47); // SYN+ACK
  frame.writeUInt16BE(64240, 48);

  marker.copy(frame, 54);

  // Cabecera de paquete libpcap (16 bytes) + frame Ethernet
  const nowSec = Math.floor(Date.now() / 1000);
  const pktHeader = Buffer.alloc(16);
  pktHeader.writeUInt32LE(nowSec, 0);
  pktHeader.writeUInt32LE(123456, 4);
  pktHeader.writeUInt32LE(frame.length, 8);
  pktHeader.writeUInt32LE(frame.length, 12);

  const buffer = Buffer.concat([globalHeader, pktHeader, frame]);
  const sha256Hash = crypto.createHash('sha256').update(buffer).digest('hex');
  return { buffer, sha256Hash, packetCount: 1 };
}

async function uploadPcapArtifact(apiUrl, token, executionId, nodeId, pcapData) {
  const form = new FormData();
  const fileName = `${executionId}.pcap`;
  form.append('executionId', executionId);
  form.append('nodeId', nodeId);
  form.append('sha256Hash', pcapData.sha256Hash);
  form.append('fileName', fileName);
  form.append(
    'file',
    new Blob([pcapData.buffer], { type: 'application/vnd.tcpdump.pcap' }),
    fileName,
  );

  const response = await fetch(`${apiUrl}/evidence/pcap`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
    },
    body: form,
  });

  const payload = await response.json();
  if (!response.ok) {
    throw new Error(`Fallo subida PCAP (${response.status}): ${JSON.stringify(payload)}`);
  }

  return payload;
}

function buildTelemetryForCommand(command, nodeId, pcapUploadResult, pcapData) {
  const vector = String(command.vector || 'TCP_CONNECT').toUpperCase();
  const base = {
    executionId: command.executionId,
    nodeId,
    targetId: command.targetId,
    timestamp: new Date().toISOString(),
    status: 'SUCCESS',
    observedResult: 'ALLOWED',
    durationMs: 42,
  };

  if (vector === 'PCAP') {
    return {
      ...base,
      durationMs: 185,
      metrics: {
        pcapEvidence: {
          pcapSha256: pcapData.sha256Hash,
          pcapSizeBytes: pcapData.buffer.length,
          packetCount: pcapData.packetCount,
          storagePath: pcapUploadResult.storagePath || `evidence/pcap/${command.executionId}.pcap`,
        },
      },
    };
  }

  if (vector === 'DNS_CHECK') {
    const domain = command.parameters?.dnsQuery?.domain || 'internal.service.netguard.local';
    return {
      ...base,
      durationMs: 15,
      metrics: {
        rttMs: 15,
        dnsDetails: {
          queryDomain: domain,
          resolvedIps: [command.targetIp || '10.50.20.10'],
          responseCode: 'NOERROR',
          authoritative: true,
        },
      },
    };
  }

  if (vector === 'TLS_CHECK' || vector === 'TLS_AUDIT') {
    const hostname = command.parameters?.tlsHostname || 'secure.netguard.local';
    return {
      ...base,
      durationMs: 65,
      metrics: {
        rttMs: 18,
        tlsDetails: {
          tlsVersion: 'TLSv1.3',
          cipherSuite: 'TLS_AES_256_GCM_SHA384',
          peerCertificateSubject: `CN=${hostname}`,
          peerCertificateIssuer: 'CN=NetGuard Root CA',
          validUntil: '2027-11-14T00:00:00.000Z',
          handshakeSuccessful: true,
        },
      },
    };
  }

  if (vector === 'LIMITED_RECON' || vector === 'RECONNAISSANCE' || vector === 'TCP_PORT_CHECK') {
    const targetPorts = Array.isArray(command.parameters?.ports) && command.parameters.ports.length > 0
      ? command.parameters.ports
      : [command.port || 8080];
    return {
      ...base,
      durationMs: 95,
      metrics: {
        rttMs: 14,
        openPorts: targetPorts,
        closedPorts: [],
        filteredPorts: [],
      },
    };
  }

  return {
    ...base,
    durationMs: 19,
    metrics: {
      rttMs: 19,
    },
  };
}

function buildHeartbeatPayload(nodeId, firmwareVersion, startedAtMs) {
  return {
    nodeId,
    firmwareVersion,
    status: 'ACTIVE',
    timestamp: new Date().toISOString(),
    uptimeMs: Math.max(1000, Date.now() - startedAtMs),
    metrics: {
      cpuUsagePercent: 6.4,
      memoryUsedBytes: 150994944,
      memoryTotalBytes: 1073741824,
      temperatureCelsius: 43.2,
    },
  };
}

function createMqttClient(opts, identity) {
  return new Promise((resolve, reject) => {
    const client = connect(opts.mqttUrl, {
      protocolVersion: 5,
      clean: true,
      keepalive: 15,
      reconnectPeriod: 2000,
      connectTimeout: 8000,
      clientId: `ng-edge-${identity.nodeId}-${crypto.randomBytes(4).toString('hex')}`,
      username: identity.mqttUsername,
      password: identity.mqttPassword,
      ca: identity.ca,
      cert: identity.cert,
      key: identity.key,
      rejectUnauthorized: !opts.insecure,
    });

    const onError = (err) => {
      client.removeListener('connect', onConnect);
      reject(err);
    };

    const onConnect = () => {
      client.removeListener('error', onError);
      resolve(client);
    };

    client.once('error', onError);
    client.once('connect', onConnect);
  });
}

async function publishJson(client, topic, payload) {
  await client.publishAsync(topic, JSON.stringify(payload), { qos: 1, retain: false });
}

async function processCommandMessage({
  client,
  rawPayload,
  nodeId,
  apiUrl,
  getToken,
  validators,
}) {
  let command;
  try {
    command = JSON.parse(rawPayload.toString('utf8'));
  } catch (err) {
    throw new Error(`Payload de comando no es JSON valido: ${err.message}`);
  }

  if (!validators.validateCommand(command)) {
    const detail = JSON.stringify(validators.validateCommand.errors);
    throw new Error(`Comando entrante incumple audit-command.schema.json: ${detail}`);
  }

  const executionId = command.executionId;
  const vector = String(command.vector || 'TCP_CONNECT').toUpperCase();
  console.log(
    `[EDGE-HARNESS] Orden recibida: executionId=${executionId} vector=${vector} target=${command.targetId}:${command.port}`,
  );

  // 1. Reportar RECEIVED
  await publishJson(client, `netguard/nodes/${nodeId}/result`, {
    executionId,
    nodeId,
    status: 'RECEIVED',
    vector,
    timestamp: new Date().toISOString(),
  });

  // 2. Reportar RUNNING
  await publishJson(client, `netguard/nodes/${nodeId}/result`, {
    executionId,
    nodeId,
    status: 'RUNNING',
    vector,
    timestamp: new Date().toISOString(),
  });

  // 3. Si es captura PCAP, generar y subir evidencia binaria autenticada antes de publicar telemetria
  let pcapUploadResult = null;
  let pcapData = null;
  if (vector === 'PCAP') {
    const token = await getToken();
    pcapData = buildSyntheticPcapBuffer(executionId, command);
    pcapUploadResult = await uploadPcapArtifact(apiUrl, token, executionId, nodeId, pcapData);
    console.log(
      `[EDGE-HARNESS] PCAP subido: id=${pcapUploadResult.id || pcapUploadResult.evidenceId} sha256=${pcapData.sha256Hash} bytes=${pcapData.buffer.length}`,
    );
  }

  // 4. Construir, validar contra telemetry.schema.json y publicar telemetria final
  const telemetry = buildTelemetryForCommand(command, nodeId, pcapUploadResult, pcapData);
  if (!validators.validateTelemetry(telemetry)) {
    const detail = JSON.stringify(validators.validateTelemetry.errors);
    throw new Error(`Telemetria generada incumple telemetry.schema.json: ${detail}`);
  }

  await publishJson(client, `netguard/nodes/${nodeId}/telemetry`, telemetry);
  console.log(
    `[EDGE-HARNESS] Telemetria publicada: executionId=${executionId} vector=${vector} observed=${telemetry.observedResult}`,
  );

  return { command, telemetry, pcapUploadResult, pcapData };
}

async function resolveTargetForSelfTest(apiUrl, token, preferredSegment) {
  const [assetsRaw, segmentsRaw, topology] = await Promise.all([
    httpJson(`${apiUrl}/topology/assets`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => []),
    httpJson(`${apiUrl}/topology/segments`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => []),
    httpJson(`${apiUrl}/topology`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => ({})),
  ]);

  const assets = Array.isArray(assetsRaw) ? assetsRaw : [];
  const segments = Array.isArray(segmentsRaw) ? segmentsRaw : [];
  const edges = Array.isArray(topology?.edges) ? topology.edges : [];

  const validAssets = assets.filter((asset) => typeof asset.ip === 'string' && asset.ip.length > 0);

  if (preferredSegment && validAssets.length > 0) {
    const direct = validAssets.find((a) => a.segmentId === preferredSegment);
    if (direct) {
      return { segmentId: preferredSegment, targetAsset: direct };
    }
    const viaEdge = validAssets.find((a) =>
      edges.some(
        (e) =>
          e.fromSegmentId === preferredSegment &&
          e.toSegmentId === a.segmentId &&
          e.allowed !== false,
      ),
    );
    if (viaEdge) {
      return { segmentId: preferredSegment, targetAsset: viaEdge };
    }
  }

  if (validAssets.length > 0) {
    const reachableEdge = edges.find(
      (e) => e.allowed !== false && validAssets.some((a) => a.segmentId === e.toSegmentId),
    );
    if (reachableEdge) {
      const target = validAssets.find((a) => a.segmentId === reachableEdge.toSegmentId);
      if (target) {
        return { segmentId: reachableEdge.fromSegmentId, targetAsset: target };
      }
    }
    const fallbackAsset = validAssets[0];
    return {
      segmentId: fallbackAsset.segmentId || preferredSegment || segments[0]?.id || 'seg-edge-harness',
      targetAsset: fallbackAsset,
    };
  }

  const segId = preferredSegment || segments[0]?.id || 'seg-edge-harness';
  if (!segments.some((s) => s.id === segId)) {
    try {
      await httpJson(`${apiUrl}/topology/segments`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: {
          id: segId,
          name: 'Laboratorio NG-Edge Harness',
          cidr: '10.20.40.0/24',
          type: 'LAB',
        },
      });
    } catch (err) {
      if (err.status !== 409) {
        throw err;
      }
    }
  }

  const createdAsset = await httpJson(`${apiUrl}/topology/assets`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: {
      id: `asset-edge-target-${Date.now().toString().slice(-6)}`,
      name: 'Objetivo NG-Edge Harness',
      type: 'SERVER',
      ip: '10.20.40.50',
      segmentId: segId,
    },
  });

  return { segmentId: segId, targetAsset: createdAsset };
}

function buildExecutionBody(nodeId, vector) {
  const base = { nodeId, vector };
  switch (vector) {
    case 'DNS_CHECK':
      return {
        ...base,
        parameters: {
          timeoutMs: 5000,
          dnsQuery: { domain: 'internal.service.netguard.local', recordType: 'A' },
        },
      };
    case 'TLS_CHECK':
    case 'TLS_AUDIT':
      return {
        ...base,
        port: 443,
        parameters: {
          timeoutMs: 5000,
          tlsHostname: 'secure.netguard.local',
          verifyCertificate: true,
        },
      };
    case 'LIMITED_RECON':
    case 'RECONNAISSANCE':
    case 'TCP_PORT_CHECK':
      return {
        ...base,
        port: 8080,
        parameters: {
          timeoutMs: 5000,
          ports: [8080, 8443],
        },
      };
    case 'PCAP':
      return {
        ...base,
        port: 8080,
        parameters: {
          timeoutMs: 10000,
          pcapConfig: {
            interface: 'eth0',
            filter: 'tcp and port 8080',
            packetCount: 10,
            snaplen: 1514,
          },
        },
      };
    default:
      return {
        ...base,
        port: 8080,
        parameters: { timeoutMs: 5000 },
      };
  }
}

async function waitForExecutionCompletion(apiUrl, token, executionId, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const execution = await httpJson(`${apiUrl}/audits/executions/${executionId}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (execution.status === 'COMPLETED' || execution.status === 'ERROR') {
        return execution;
      }
    } catch (err) {
      if (err.status !== 404) {
        throw err;
      }
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Tiempo agotado (${timeoutMs} ms) esperando estado COMPLETED para executionId=${executionId}`);
}

async function runSelfTest(opts, identity, validators) {
  console.log('[EDGE-HARNESS] Iniciando modo --self-test...');
  const startedAtMs = Date.now();
  const token = await loginOperator(opts.apiUrl, opts.apiUser, opts.apiPassword);
  console.log(`[EDGE-HARNESS] Sesion JWT autenticada como ${opts.apiUser}`);

  const { segmentId, targetAsset } = await resolveTargetForSelfTest(opts.apiUrl, token, opts.segment);
  console.log(`[EDGE-HARNESS] Topologia seleccionada: segment=${segmentId} targetAsset=${targetAsset.id} (${targetAsset.ip})`);

  const registered = await registerEdgeNode(opts.apiUrl, identity.nodeId, opts, segmentId);
  console.log(`[EDGE-HARNESS] Sonda registrada: nodeId=${registered.nodeId} nodeType=${registered.nodeType} arch=${registered.architecture}`);

  const client = await createMqttClient(opts, identity);
  const commandTopic = `netguard/nodes/${identity.nodeId}/command`;
  await client.subscribeAsync(commandTopic, { qos: 1 });
  console.log(`[EDGE-HARNESS] Conectado por MQTTS TLS y suscrito a ${commandTopic}`);

  try {
    const heartbeat = buildHeartbeatPayload(identity.nodeId, opts.firmwareVersion, startedAtMs);
    if (!validators.validateHeartbeat(heartbeat)) {
      throw new Error(`Heartbeat invalido: ${JSON.stringify(validators.validateHeartbeat.errors)}`);
    }
    await publishJson(client, `netguard/nodes/${identity.nodeId}/heartbeat`, heartbeat);
    console.log('[EDGE-HARNESS] Heartbeat NG-Edge validado y publicado por MQTTS');

    const auditId = `AUDIT-EDGE-HARNESS-${Date.now()}`;
    const summaryResults = [];

    for (const vector of opts.vectors) {
      console.log(`[EDGE-HARNESS] Probando vector ${vector}...`);

      const defaultPort =
        vector === 'TLS_CHECK' || vector === 'TLS_AUDIT'
          ? 443
          : vector === 'DNS_CHECK'
            ? 53
            : 8080;
      const protocol =
        vector === 'DNS_CHECK'
          ? 'DNS'
          : vector === 'TLS_CHECK' || vector === 'TLS_AUDIT'
            ? 'TLS'
            : 'TCP';

      const createdCase = await httpJson(`${apiUrlOrThrow(opts.apiUrl)}/test-cases`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: {
          auditId,
          sourceNodeId: identity.nodeId,
          targetId: targetAsset.id,
          protocol,
          port: defaultPort,
          vector,
          expectedResult: 'ALLOWED',
        },
      });

      const testCaseId = createdCase.id;
      const processedPromise = new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          client.removeListener('message', onMsg);
          reject(new Error(`Timeout esperando comando MQTT para vector=${vector}`));
        }, opts.timeoutMs);

        const onMsg = async (topic, payload) => {
          if (topic !== commandTopic) {
            return;
          }
          clearTimeout(timer);
          client.removeListener('message', onMsg);
          try {
            const outcome = await processCommandMessage({
              client,
              rawPayload: payload,
              nodeId: identity.nodeId,
              apiUrl: opts.apiUrl,
              getToken: async () => token,
              validators,
            });
            resolve(outcome);
          } catch (err) {
            reject(err);
          }
        };

        client.on('message', onMsg);
      });

      const dispatched = await httpJson(`${opts.apiUrl}/test-cases/${testCaseId}/execute`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: buildExecutionBody(identity.nodeId, vector),
      });

      const processed = await processedPromise;
      if (processed.command.executionId !== dispatched.executionId) {
        throw new Error(`Desajuste executionId: HTTP=${dispatched.executionId} MQTT=${processed.command.executionId}`);
      }

      const executionDetail = await waitForExecutionCompletion(
        opts.apiUrl,
        token,
        dispatched.executionId,
        opts.timeoutMs,
      );

      if (executionDetail.status !== 'COMPLETED') {
        throw new Error(`Estado inesperado en ejecucion ${dispatched.executionId}: ${executionDetail.status}`);
      }

      const verdict = executionDetail.verdict || executionDetail.evaluationResult || executionDetail.result;
      if (verdict !== 'PASS') {
        throw new Error(`Veredicto inesperado en ejecucion ${dispatched.executionId}: ${verdict}`);
      }

      const auditsFiltered = await httpJson(
        `${opts.apiUrl}/audits?nodeType=ORANGE_PI&vector=${encodeURIComponent(vector)}&verdict=PASS&auditId=${encodeURIComponent(auditId)}`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      if (!Array.isArray(auditsFiltered) || auditsFiltered.length === 0) {
        throw new Error(`GET /audits con filtros no retorno la campana ${auditId}`);
      }

      const historyFiltered = await httpJson(
        `${opts.apiUrl}/audits/history?nodeType=ORANGE_PI&nodeId=${encodeURIComponent(identity.nodeId)}&vector=${encodeURIComponent(vector)}&status=COMPLETED&verdict=PASS`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      const historyMatch = Array.isArray(historyFiltered)
        ? historyFiltered.find((item) => item.executionId === dispatched.executionId)
        : null;
      if (!historyMatch) {
        throw new Error(`GET /audits/history con filtros no incluyo executionId=${dispatched.executionId}`);
      }

      let verifiedSha256 = null;
      if (vector === 'PCAP') {
        const evidences = executionDetail.pcapEvidences || historyMatch.pcapEvidences || [];
        if (!Array.isArray(evidences) || evidences.length === 0) {
          throw new Error(`La ejecucion PCAP ${dispatched.executionId} no incluyo referencias pcapEvidences`);
        }
        const firstEvidence = evidences[0];
        const downloadUrl = firstEvidence.downloadUrl?.startsWith('http')
          ? firstEvidence.downloadUrl
          : `${opts.apiUrl.replace(/\/api\/v1$/, '')}${firstEvidence.downloadUrl}`;

        const dlResponse = await fetch(downloadUrl, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!dlResponse.ok) {
          throw new Error(`Descarga PCAP fallo (${dlResponse.status}) en ${downloadUrl}`);
        }
        const downloadedBytes = Buffer.from(await dlResponse.arrayBuffer());
        const downloadedSha256 = crypto.createHash('sha256').update(downloadedBytes).digest('hex');
        const headerChecksum = (dlResponse.headers.get('x-checksum-sha256') || '').toLowerCase();

        if (downloadedSha256 !== processed.pcapData.sha256Hash) {
          throw new Error(`SHA-256 descargado (${downloadedSha256}) difiere del subido (${processed.pcapData.sha256Hash})`);
        }
        if (headerChecksum && headerChecksum !== downloadedSha256) {
          throw new Error(`Cabecera X-Checksum-Sha256 (${headerChecksum}) difiere del contenido binario (${downloadedSha256})`);
        }
        verifiedSha256 = downloadedSha256;
      }

      summaryResults.push({
        vector,
        executionId: dispatched.executionId,
        status: executionDetail.status,
        verdict,
        nodeType: executionDetail.nodeMetadata?.nodeType || executionDetail.nodeType || 'ORANGE_PI',
        pcapSha256: verifiedSha256,
      });
    }

    console.log('[EDGE-HARNESS] SELF-TEST COMPLETADO EXITOSAMENTE:');
    console.log(JSON.stringify({ auditId, nodeId: identity.nodeId, results: summaryResults }, null, 2));
  } finally {
    await client.endAsync(true).catch(() => {});
  }
}

function apiUrlOrThrow(url) {
  if (!url) {
    throw new Error('apiUrl requerido');
  }
  return url;
}

async function runDaemonOrOnce(opts, identity, validators) {
  const startedAtMs = Date.now();
  const logicalSegment = opts.segment || 'seg-lan-users';
  const registered = await registerEdgeNode(opts.apiUrl, identity.nodeId, opts, logicalSegment);
  console.log(
    `[EDGE-HARNESS] Sonda NG-Edge registrada: nodeId=${registered.nodeId} nodeType=${registered.nodeType} arch=${registered.architecture} segment=${logicalSegment}`,
  );

  let cachedToken = null;
  const getToken = async () => {
    if (!cachedToken) {
      cachedToken = await loginOperator(opts.apiUrl, opts.apiUser, opts.apiPassword);
    }
    return cachedToken;
  };

  const client = await createMqttClient(opts, identity);
  const commandTopic = `netguard/nodes/${identity.nodeId}/command`;
  await client.subscribeAsync(commandTopic, { qos: 1 });
  console.log(`[EDGE-HARNESS] Conectado a ${opts.mqttUrl}, escuchando en ${commandTopic}`);

  const sendHeartbeat = async () => {
    const payload = buildHeartbeatPayload(identity.nodeId, opts.firmwareVersion, startedAtMs);
    if (!validators.validateHeartbeat(payload)) {
      throw new Error(`Heartbeat invalido: ${JSON.stringify(validators.validateHeartbeat.errors)}`);
    }
    await publishJson(client, `netguard/nodes/${identity.nodeId}/heartbeat`, payload);
  };

  await sendHeartbeat();
  const hbTimer = setInterval(() => {
    sendHeartbeat().catch((err) => {
      console.error(`[EDGE-HARNESS] Error publicando heartbeat: ${err.message}`);
    });
  }, opts.heartbeatMs);

  const shutdown = async (code = 0) => {
    clearInterval(hbTimer);
    await client.endAsync(true).catch(() => {});
    process.exit(code);
  };

  process.on('SIGINT', () => void shutdown(0));
  process.on('SIGTERM', () => void shutdown(0));

  if (opts.once) {
    const waitTimer = setTimeout(() => {
      console.error(`[EDGE-HARNESS] Timeout (${opts.timeoutMs} ms) esperando una orden RUN_AUDIT`);
      void shutdown(1);
    }, opts.timeoutMs);

    client.on('message', (topic, rawPayload) => {
      if (topic !== commandTopic) {
        return;
      }
      clearTimeout(waitTimer);
      processCommandMessage({
        client,
        rawPayload,
        nodeId: identity.nodeId,
        apiUrl: opts.apiUrl,
        getToken,
        validators,
      })
        .then(() => shutdown(0))
        .catch((err) => {
          console.error(`[EDGE-HARNESS] Error procesando orden: ${err.message}`);
          void shutdown(1);
        });
    });
    return;
  }

  client.on('message', (topic, rawPayload) => {
    if (topic !== commandTopic) {
      return;
    }
    processCommandMessage({
      client,
      rawPayload,
      nodeId: identity.nodeId,
      apiUrl: opts.apiUrl,
      getToken,
      validators,
    }).catch((err) => {
      console.error(`[EDGE-HARNESS] Error procesando orden: ${err.message}`);
    });
  });
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printUsage();
    return;
  }

  const validators = loadAjvValidators();
  const identity = resolveMqttCredentials(opts);

  if (opts.selfTest) {
    await runSelfTest(opts, identity, validators);
    return;
  }

  await runDaemonOrOnce(opts, identity, validators);
}

main().catch((err) => {
  console.error(`[EDGE-HARNESS] Error fatal: ${err.message}`);
  process.exit(1);
});
