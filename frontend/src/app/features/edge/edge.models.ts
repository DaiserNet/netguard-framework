export const EDGE_VERSION = '1.0.0-draft.1';
export const EDGE_VECTORS = [
  'TCP_CONNECT',
  'TCP_PORT_CHECK',
  'LIMITED_RECON',
  'DNS_CHECK',
  'TLS_CHECK',
  'PCAP',
] as const;
export type EdgeVector = (typeof EDGE_VECTORS)[number];
export type EdgeStatus = 'SENT' | 'RECEIVED' | 'RUNNING' | 'COMPLETED' | 'ERROR';
export interface EdgeNode {
  nodeId: string;
  firmwareVersion: string;
  ipAddress: string;
  logicalSegment: string;
  deviceType: 'ESP32' | 'ORANGE_PI' | 'UNKNOWN';
  agentVersion: string;
  capabilities: EdgeVector[];
  status: string;
  lastActivityAt: string;
}
export interface EdgeTarget {
  targetId: string;
  label: string;
  ipAddress: string;
  ports: number[];
  vectors: EdgeVector[];
  maxDurationMs: number;
}
export interface EdgeManifest {
  contractVersion: string;
  enabled: boolean;
  authorizedSegments: string[];
  vectors: EdgeVector[];
  pcapDownload: boolean;
  maxEvidenceBytes: number;
  targets: EdgeTarget[];
}
export interface EdgeEvidence {
  evidenceId: string;
  executionId: string;
  nodeId: string;
  sha256: string;
  sizeBytes: number;
  mediaType: string;
  status: 'PENDING' | 'VERIFIED' | 'REJECTED';
  createdAt: string;
}
export interface EdgeObservation {
  port: number;
  diagnostic: string;
  durationMs: number;
  firewallCorroborated: boolean;
  detail: string;
}
export interface EdgeExecution {
  contractVersion: string;
  executionId: string;
  commandId: string;
  auditId: string;
  testId: string;
  nodeId: string;
  vector: EdgeVector;
  status: EdgeStatus;
  sequence: number;
  occurredAt: string;
  verdict: 'PASS' | 'FAIL' | 'ERROR' | null;
  expectation: Record<string, unknown>;
  observations: EdgeObservation[];
  dns?: {
    server: string;
    query: string;
    rcode: string;
    answers: string[];
    durationMs: number;
    error?: string;
  };
  tls?: {
    hostname: string;
    version: string | null;
    certificateVerified: boolean | null;
    error: string | null;
  };
  technicalError?: string | null;
  evidence: EdgeEvidence[];
}
export interface EdgeDraft {
  auditId: string;
  nodeId: string;
  targetId: string;
  vector: EdgeVector;
  ports: string;
  durationMs: number;
  access: string;
  dnsServer: string;
  query: string;
  rcode: string;
  answers: string;
  hostname: string;
  certificateVerified: boolean;
  minTlsVersion: string;
}
export interface EdgeCreateTest {
  contractVersion: string;
  auditId: string;
  sourceNodeId: string;
  targetId: string;
  vector: EdgeVector;
  protocol: 'TCP' | 'UDP';
  parameters: {
    ports: number[];
    durationMs: number;
    dnsServer?: string;
    query?: string;
    hostname?: string;
  };
  expectation: Record<string, unknown>;
}
export interface EdgeRegistration {
  contractVersion: string;
  nodeId: string;
  firmwareVersion: string;
  ipAddress: string;
  logicalSegment: string;
  deviceType: 'ESP32' | 'ORANGE_PI';
  agentVersion: string;
  capabilities: EdgeVector[];
}
export interface EdgeScenario {
  key: string;
  label: string;
  execution: EdgeExecution;
}
export interface EdgeDemo {
  manifest: EdgeManifest;
  nodes: unknown[];
  scenarios: EdgeScenario[];
}
export const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$/;
export const HOST =
  /^(?=.{1,253}$)([A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)*[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/;
export function ipv4(value: string): boolean {
  return (
    /^(0|[1-9]\d{0,2})(\.(0|[1-9]\d{0,2})){3}$/.test(value) &&
    value.split('.').every((n) => Number(n) <= 255)
  );
}
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw Error('Respuesta Edge inválida.');
  return value as Record<string, unknown>;
}
const text = (v: unknown) => (typeof v === 'string' ? v : '');
export function normalizeEdgeNode(value: unknown): EdgeNode {
  const d = object(value),
    rawType = d['deviceType'] ?? d['device_type'];
  const type =
    rawType === undefined
      ? 'ESP32'
      : rawType === 'ESP32' || rawType === 'ORANGE_PI'
        ? rawType
        : 'UNKNOWN';
  return {
    nodeId: text(d['nodeId'] ?? d['node_id']),
    firmwareVersion: text(d['firmwareVersion'] ?? d['firmware_version']),
    ipAddress: text(d['ipAddress'] ?? d['ip']),
    logicalSegment: text(d['logicalSegment'] ?? d['logical_segment']),
    deviceType: type,
    agentVersion: text(d['agentVersion']),
    capabilities:
      type === 'UNKNOWN'
        ? []
        : Array.isArray(d['capabilities'])
          ? d['capabilities'].filter((x): x is EdgeVector => EDGE_VECTORS.includes(x as EdgeVector))
          : [],
    status: text(d['status']),
    lastActivityAt: text(d['lastActivityAt'] ?? d['last_activity_at']),
  };
}
export function parseManifest(value: unknown): EdgeManifest {
  const m = object(value);
  if (
    m['contractVersion'] !== EDGE_VERSION ||
    m['enabled'] !== true ||
    !Array.isArray(m['targets']) ||
    !Array.isArray(m['vectors']) ||
    !m['vectors'].every((v) => EDGE_VECTORS.includes(v as EdgeVector)) ||
    !Array.isArray(m['authorizedSegments']) ||
    !m['authorizedSegments'].every((x) => typeof x === 'string' && ID.test(x)) ||
    typeof m['pcapDownload'] !== 'boolean' ||
    !Number.isInteger(m['maxEvidenceBytes']) ||
    Number(m['maxEvidenceBytes']) < 24 ||
    Number(m['maxEvidenceBytes']) > 10485760
  )
    throw Error('Backend Edge pendiente o contrato incompatible. No se habilitaron operaciones.');
  for (const value of m['targets']) {
    const t = object(value);
    if (
      !ID.test(text(t['targetId'])) ||
      !text(t['label']) ||
      !ipv4(text(t['ipAddress'])) ||
      !Array.isArray(t['ports']) ||
      !t['ports'].every((p) => Number.isInteger(p) && p >= 1 && p <= 65535) ||
      !Array.isArray(t['vectors']) ||
      !t['vectors'].every((v) => EDGE_VECTORS.includes(v as EdgeVector)) ||
      !Number.isInteger(t['maxDurationMs']) ||
      Number(t['maxDurationMs']) < 1000 ||
      Number(t['maxDurationMs']) > 60000
    )
      throw Error('Política de destinos inválida.');
  }
  return m as unknown as EdgeManifest;
}
export function parseExecution(value: unknown): EdgeExecution {
  const e = object(value);
  if (
    e['contractVersion'] !== EDGE_VERSION ||
    !['executionId', 'commandId', 'auditId', 'testId', 'nodeId'].every((k) =>
      ID.test(text(e[k])),
    ) ||
    !EDGE_VECTORS.includes(e['vector'] as EdgeVector) ||
    !['SENT', 'RECEIVED', 'RUNNING', 'COMPLETED', 'ERROR'].includes(text(e['status'])) ||
    !Number.isInteger(e['sequence']) ||
    Number(e['sequence']) < 0 ||
    Number(e['sequence']) > 2147483647 ||
    !Number.isFinite(Date.parse(text(e['occurredAt']))) ||
    !Array.isArray(e['observations']) ||
    !Array.isArray(e['evidence'])
  )
    throw Error('Evento o resultado Edge incompatible.');
  if (
    ['SENT', 'RECEIVED', 'RUNNING'].includes(text(e['status']))
      ? e['verdict'] !== null
      : e['status'] === 'ERROR'
        ? e['verdict'] !== 'ERROR'
        : !['PASS', 'FAIL'].includes(text(e['verdict']))
  )
    throw Error('Estado y evaluación incompatibles.');
  object(e['expectation']);
  for (const x of e['observations']) {
    const o = object(x);
    if (
      !Number.isInteger(o['port']) ||
      Number(o['port']) < 1 ||
      Number(o['port']) > 65535 ||
      ![
        'CONNECTED',
        'RST',
        'TIMEOUT',
        'NO_ROUTE',
        'EXECUTION_ERROR',
        'BLOCKED_CORROBORATED',
      ].includes(text(o['diagnostic'])) ||
      typeof o['durationMs'] !== 'number' ||
      !Number.isFinite(o['durationMs']) ||
      o['durationMs'] < 0 ||
      typeof o['firewallCorroborated'] !== 'boolean' ||
      typeof o['detail'] !== 'string'
    )
      throw Error('Observación TCP inválida.');
  }
  for (const x of e['evidence']) {
    const p = object(x);
    if (
      !ID.test(text(p['evidenceId'])) ||
      p['executionId'] !== e['executionId'] ||
      p['nodeId'] !== e['nodeId'] ||
      !['PENDING', 'VERIFIED', 'REJECTED'].includes(text(p['status'])) ||
      !Number.isInteger(p['sizeBytes']) ||
      Number(p['sizeBytes']) < 0 ||
      Number(p['sizeBytes']) > 10485760 ||
      !/^[a-f0-9]{64}$/.test(text(p['sha256'])) ||
      p['mediaType'] !== 'application/vnd.tcpdump.pcap'
    )
      throw Error('Metadatos PCAP inválidos.');
  }
  if (e['dns'] !== undefined) {
    const d = object(e['dns']);
    if (
      !text(d['server']) ||
      !text(d['query']) ||
      !text(d['rcode']) ||
      !Array.isArray(d['answers']) ||
      !d['answers'].every((x) => typeof x === 'string') ||
      typeof d['durationMs'] !== 'number' ||
      !Number.isFinite(d['durationMs']) ||
      d['durationMs'] < 0
    )
      throw Error('Observación DNS inválida.');
  }
  if (e['tls'] !== undefined) {
    const t = object(e['tls']);
    if (
      !text(t['hostname']) ||
      !(t['version'] === null || typeof t['version'] === 'string') ||
      !(t['certificateVerified'] === null || typeof t['certificateVerified'] === 'boolean') ||
      !(t['error'] === null || typeof t['error'] === 'string')
    )
      throw Error('Observación TLS inválida.');
  }
  return e as unknown as EdgeExecution;
}
export function mergeExecution(current: EdgeExecution[], next: EdgeExecution): EdgeExecution[] {
  const old = current.find((x) => x.executionId === next.executionId);
  const ranks = { SENT: 0, RECEIVED: 1, RUNNING: 2, COMPLETED: 3, ERROR: 3 };
  if (
    old &&
    (next.sequence <= old.sequence ||
      ranks[next.status] < ranks[old.status] ||
      (['COMPLETED', 'ERROR'].includes(old.status) &&
        (next.status !== old.status || next.verdict !== old.verdict)) ||
      ['commandId', 'auditId', 'testId', 'nodeId', 'vector'].some(
        (k) => old[k as keyof EdgeExecution] !== next[k as keyof EdgeExecution],
      ))
  )
    return current;
  return [next, ...current.filter((x) => x.executionId !== next.executionId)]
    .sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt))
    .slice(0, 200);
}
export function availability(node: EdgeNode, now = Date.now()): string {
  if (node.status !== 'ACTIVE') return node.status || 'DESCONOCIDO';
  const at = Date.parse(node.lastActivityAt);
  return !Number.isFinite(at) || now - at > 15000 || at > now + 5000
    ? 'SIN SEÑAL RECIENTE'
    : 'ACTIVE';
}
export function createEdgeTest(
  d: EdgeDraft,
  nodes: EdgeNode[],
  manifest: EdgeManifest,
  now = Date.now(),
): EdgeCreateTest {
  if (!ID.test(d.auditId))
    throw Error(
      'Usa un ID de auditoría de 1 a 100 caracteres alfanuméricos, punto, guion o dos puntos.',
    );
  const node = nodes.find((n) => n.nodeId === d.nodeId),
    target = manifest.targets.find((t) => t.targetId === d.targetId);
  if (!node || availability(node, now) !== 'ACTIVE')
    throw Error('Selecciona una sonda activa con señal reciente.');
  if (!manifest.authorizedSegments.includes(node.logicalSegment))
    throw Error('El segmento no está autorizado por el servidor.');
  if (
    !node.capabilities.includes(d.vector) ||
    !manifest.vectors.includes(d.vector) ||
    !target?.vectors.includes(d.vector)
  )
    throw Error('El vector no está habilitado para esta sonda y destino.');
  const pieces = d.ports.split(',').map((v) => v.trim());
  if (pieces.some((p) => !/^\d+$/.test(p)))
    throw Error('Los puertos deben ser números separados por comas.');
  const ports = pieces.map(Number);
  if (
    ports.length > 32 ||
    new Set(ports).size !== ports.length ||
    ports.some((p) => !Number.isInteger(p) || p < 1 || p > 65535 || !target.ports.includes(p))
  )
    throw Error('Usa hasta 32 puertos únicos autorizados para el destino.');
  if (d.vector !== 'LIMITED_RECON' && ports.length !== 1)
    throw Error('Este vector requiere un único puerto.');
  if (
    !Number.isInteger(d.durationMs) ||
    d.durationMs < 1000 ||
    d.durationMs > Math.min(60000, target.maxDurationMs)
  )
    throw Error('La duración debe respetar el límite del destino (entre 1000 y 60000 ms).');
  const parameters: EdgeCreateTest['parameters'] = { ports, durationMs: d.durationMs };
  let expectation: Record<string, unknown> = {};
  if (['TCP_CONNECT', 'TCP_PORT_CHECK', 'LIMITED_RECON'].includes(d.vector)) {
    if (!['ALLOWED', 'BLOCKED', 'UNREACHABLE'].includes(d.access))
      throw Error('Expectativa TCP inválida.');
    expectation = { access: d.access };
  }
  if (d.vector === 'DNS_CHECK') {
    if (
      d.dnsServer !== target.ipAddress ||
      !HOST.test(d.query) ||
      !['NOERROR', 'NXDOMAIN', 'SERVFAIL', 'REFUSED'].includes(d.rcode)
    )
      throw Error('DNS requiere el servidor autorizado, una consulta válida y un RCODE esperado.');
    const answers = d.answers
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean);
    if (answers.some((a) => !ipv4(a)) || answers.length > 32)
      throw Error('Las respuestas DNS esperadas deben ser direcciones IPv4 (hasta 32).');
    parameters.dnsServer = d.dnsServer;
    parameters.query = d.query;
    expectation = { rcode: d.rcode, answers };
  }
  if (d.vector === 'TLS_CHECK') {
    if (!HOST.test(d.hostname) || !['TLSv1.2', 'TLSv1.3'].includes(d.minTlsVersion))
      throw Error('Define un hostname y una versión TLS válida.');
    parameters.hostname = d.hostname;
    expectation = { certificateVerified: d.certificateVerified, minTlsVersion: d.minTlsVersion };
  }
  return {
    contractVersion: EDGE_VERSION,
    auditId: d.auditId,
    sourceNodeId: node.nodeId,
    targetId: target.targetId,
    vector: d.vector,
    protocol: d.vector === 'DNS_CHECK' ? 'UDP' : 'TCP',
    parameters,
    expectation,
  };
}
export function validateRegistration(d: EdgeRegistration, manifest?: EdgeManifest): void {
  if (
    d.contractVersion !== EDGE_VERSION ||
    !ID.test(d.nodeId) ||
    d.nodeId.length > 50 ||
    !ID.test(d.logicalSegment) ||
    !d.firmwareVersion.trim() ||
    d.firmwareVersion.length > 50 ||
    !d.agentVersion.trim() ||
    d.agentVersion.length > 255 ||
    !ipv4(d.ipAddress) ||
    !['ESP32', 'ORANGE_PI'].includes(d.deviceType) ||
    new Set(d.capabilities).size !== d.capabilities.length ||
    d.capabilities.some((v) => !EDGE_VECTORS.includes(v))
  )
    throw Error('Revisa identidad, versiones, IPv4, segmento y capacidades del registro.');
  if (manifest && !manifest.authorizedSegments.includes(d.logicalSegment))
    throw Error('Segmento no autorizado.');
}
export async function verifyPcap(
  bytes: Uint8Array,
  evidence: EdgeEvidence,
  maxBytes: number,
): Promise<void> {
  if (
    evidence.status !== 'VERIFIED' ||
    bytes.length !== evidence.sizeBytes ||
    bytes.length > Math.min(maxBytes, 10485760) ||
    bytes.length < 24
  )
    throw Error('PCAP pendiente, rechazado o tamaño incompatible.');
  const magic = Array.from(bytes.slice(0, 4))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  if (!['d4c3b2a1', 'a1b2c3d4', '4d3cb2a1', 'a1b23c4d', '0a0d0d0a'].includes(magic))
    throw Error('El archivo no tiene cabecera PCAP/PCAPNG válida.');
  const sha = Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes).buffer)),
  )
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  if (sha !== evidence.sha256) throw Error('El SHA-256 no coincide. El archivo no se guardó.');
}
