import { EdgeCreateTest, EdgeExecution, EdgeManifest, EdgeNode, EdgeRegistration, EDGE_VERSION } from '../../features/edge/edge.models';
import { TopologyResponse } from '../../features/topology/models/topology.model';

/**
 * Flag global para activar o desactivar los stubs temporales de NG-EDGE sin depender del Backend.
 * - Puede cambiarse a `false` cuando el Backend exponga los endpoints definitivos.
 * - También puede sobreescribirse en tiempo de ejecución desde la consola del navegador:
 *   `localStorage.setItem('netguard_edge_mock', 'false')` o `'true'`.
 */
export const EDGE_MOCK_ENABLED_DEFAULT = false;
export const EDGE_MOCK_STORAGE_KEY = 'netguard_edge_mock';

export const MOCK_PCAP_SHA256 =
  'acc530668c8bc60b2d229281130b1899bfc81d70fdada5c34b3236c628f739c8';
export const MOCK_PCAP_BYTES = new Uint8Array([
  212, 195, 178, 161, 2, 0, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 255, 255, 0, 0, 1, 0, 0, 0,
]);

export function isEdgeMockEnabled(): boolean {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const stored = window.localStorage.getItem(EDGE_MOCK_STORAGE_KEY);
      if (stored === 'true') return true;
      if (stored === 'false') return false;
    }
  } catch {
    // Ignorar errores de acceso a localStorage en entornos restringidos
  }
  return EDGE_MOCK_ENABLED_DEFAULT;
}

export function setEdgeMockEnabled(enabled: boolean): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(EDGE_MOCK_STORAGE_KEY, String(enabled));
    }
  } catch {
    // Ignorar errores de acceso a localStorage
  }
}

export const MOCK_EDGE_MANIFEST: EdgeManifest = {
  contractVersion: EDGE_VERSION,
  enabled: true,
  authorizedSegments: ['USERS', 'MGMT', 'LAB'],
  vectors: [
    'TCP_CONNECT',
    'TCP_PORT_CHECK',
    'LIMITED_RECON',
    'DNS_CHECK',
    'TLS_CHECK',
    'PCAP',
  ],
  pcapDownload: true,
  maxEvidenceBytes: 10485760,
  targets: [
    {
      targetId: 'srv-web-dmz',
      label: 'Portal Web Corporativo (DMZ)',
      ipAddress: '192.168.20.10',
      ports: [53, 80, 443, 8080, 8443],
      vectors: [
        'TCP_CONNECT',
        'TCP_PORT_CHECK',
        'LIMITED_RECON',
        'DNS_CHECK',
        'TLS_CHECK',
        'PCAP',
      ],
      maxDurationMs: 30000,
    },
    {
      targetId: 'dns-internal',
      label: 'Servidor DNS / Directorio Interno',
      ipAddress: '192.168.10.20',
      ports: [53, 80, 443, 8080],
      vectors: [
        'TCP_CONNECT',
        'TCP_PORT_CHECK',
        'LIMITED_RECON',
        'DNS_CHECK',
        'TLS_CHECK',
        'PCAP',
      ],
      maxDurationMs: 30000,
    },
    {
      targetId: 'lab-web',
      label: 'Servicio de laboratorio',
      ipAddress: '192.168.10.20',
      ports: [53, 80, 443, 8080],
      vectors: [
        'TCP_CONNECT',
        'TCP_PORT_CHECK',
        'LIMITED_RECON',
        'DNS_CHECK',
        'TLS_CHECK',
        'PCAP',
      ],
      maxDurationMs: 30000,
    },
  ],
};

export function createInitialMockNodes(nowIso = new Date().toISOString()): EdgeNode[] {
  return [
    {
      nodeId: 'orangepi-zero3-01',
      firmwareVersion: '2.4.0-armbian',
      ipAddress: '192.168.10.50',
      logicalSegment: 'USERS',
      deviceType: 'ORANGE_PI',
      agentVersion: '1.0.0-go-edge',
      capabilities: [
        'TCP_CONNECT',
        'TCP_PORT_CHECK',
        'LIMITED_RECON',
        'DNS_CHECK',
        'TLS_CHECK',
        'PCAP',
      ],
      status: 'ACTIVE',
      lastActivityAt: nowIso,
    },
    {
      nodeId: 'orangepi-zero3-mgmt',
      firmwareVersion: '2.4.0-armbian',
      ipAddress: '192.168.99.15',
      logicalSegment: 'MGMT',
      deviceType: 'ORANGE_PI',
      agentVersion: '1.0.0-go-edge',
      capabilities: [
        'TCP_CONNECT',
        'LIMITED_RECON',
        'DNS_CHECK',
        'TLS_CHECK',
        'PCAP',
      ],
      status: 'ACTIVE',
      lastActivityAt: nowIso,
    },
    {
      nodeId: 'esp32-s3-01',
      firmwareVersion: '1.2.0',
      ipAddress: '192.168.10.12',
      logicalSegment: 'USERS',
      deviceType: 'ESP32',
      agentVersion: '',
      capabilities: [],
      status: 'ACTIVE',
      lastActivityAt: nowIso,
    },
  ];
}

export function createInitialMockExecutions(): EdgeExecution[] {
  return [
    {
      contractVersion: EDGE_VERSION,
      executionId: 'exec-opi-tcp-pass-01',
      commandId: 'cmd-opi-tcp-01',
      auditId: 'audit-edge-users-01',
      testId: 'tc-opi-tcp-01',
      nodeId: 'orangepi-zero3-01',
      vector: 'TCP_CONNECT',
      status: 'COMPLETED',
      sequence: 4,
      occurredAt: '2026-11-18T23:50:10.000Z',
      verdict: 'PASS',
      expectation: { access: 'ALLOWED' },
      observations: [
        {
          port: 443,
          diagnostic: 'CONNECTED',
          durationMs: 18,
          firewallCorroborated: false,
          detail: 'Handshake TCP completado hacia srv-web-dmz (192.168.20.10:443).',
        },
      ],
      evidence: [
        {
          evidenceId: 'pcap-opi-tcp-01',
          executionId: 'exec-opi-tcp-pass-01',
          nodeId: 'orangepi-zero3-01',
          sha256: MOCK_PCAP_SHA256,
          sizeBytes: 24,
          mediaType: 'application/vnd.tcpdump.pcap',
          status: 'VERIFIED',
          createdAt: '2026-11-18T23:50:11.000Z',
        },
      ],
    },
    {
      contractVersion: EDGE_VERSION,
      executionId: 'exec-opi-tcp-fail-02',
      commandId: 'cmd-opi-tcp-02',
      auditId: 'audit-edge-users-01',
      testId: 'tc-opi-tcp-02',
      nodeId: 'orangepi-zero3-01',
      vector: 'TCP_PORT_CHECK',
      status: 'COMPLETED',
      sequence: 4,
      occurredAt: '2026-11-18T23:51:20.000Z',
      verdict: 'FAIL',
      expectation: { access: 'BLOCKED' },
      observations: [
        {
          port: 8080,
          diagnostic: 'CONNECTED',
          durationMs: 24,
          firewallCorroborated: false,
          detail: 'Violación de política: puerto 8080 accesible desde segmento USERS cuando se esperaba BLOCKED.',
        },
      ],
      evidence: [
        {
          evidenceId: 'pcap-opi-tcp-02',
          executionId: 'exec-opi-tcp-fail-02',
          nodeId: 'orangepi-zero3-01',
          sha256: MOCK_PCAP_SHA256,
          sizeBytes: 24,
          mediaType: 'application/vnd.tcpdump.pcap',
          status: 'VERIFIED',
          createdAt: '2026-11-18T23:51:21.000Z',
        },
      ],
    },
    {
      contractVersion: EDGE_VERSION,
      executionId: 'exec-opi-recon-03',
      commandId: 'cmd-opi-recon-03',
      auditId: 'audit-edge-users-01',
      testId: 'tc-opi-recon-03',
      nodeId: 'orangepi-zero3-01',
      vector: 'LIMITED_RECON',
      status: 'ERROR',
      sequence: 4,
      occurredAt: '2026-11-18T23:52:45.000Z',
      verdict: 'ERROR',
      expectation: { access: 'ALLOWED' },
      observations: [
        {
          port: 80,
          diagnostic: 'CONNECTED',
          durationMs: 15,
          firewallCorroborated: false,
          detail: 'Puerto 80 abierto (SYN-ACK recibido).',
        },
        {
          port: 443,
          diagnostic: 'RST',
          durationMs: 9,
          firewallCorroborated: false,
          detail: 'Puerto 443 cerrado (paquete TCP RST recibido del host destino).',
        },
        {
          port: 8080,
          diagnostic: 'TIMEOUT',
          durationMs: 5000,
          firewallCorroborated: false,
          detail: 'Timeout agotado en puerto 8080 sin corroboración de firewall.',
        },
      ],
      technicalError: 'Reconocimiento acotado con resultados mixtos (CONNECTED, RST y TIMEOUT inconcluso).',
      evidence: [
        {
          evidenceId: 'pcap-opi-recon-03',
          executionId: 'exec-opi-recon-03',
          nodeId: 'orangepi-zero3-01',
          sha256: MOCK_PCAP_SHA256,
          sizeBytes: 24,
          mediaType: 'application/vnd.tcpdump.pcap',
          status: 'VERIFIED',
          createdAt: '2026-11-18T23:52:46.000Z',
        },
      ],
    },
    {
      contractVersion: EDGE_VERSION,
      executionId: 'exec-opi-dns-pass-04',
      commandId: 'cmd-opi-dns-04',
      auditId: 'audit-edge-users-01',
      testId: 'tc-opi-dns-04',
      nodeId: 'orangepi-zero3-01',
      vector: 'DNS_CHECK',
      status: 'COMPLETED',
      sequence: 4,
      occurredAt: '2026-11-18T23:54:00.000Z',
      verdict: 'PASS',
      expectation: { rcode: 'NOERROR', answers: ['192.168.20.10'] },
      observations: [],
      dns: {
        server: '192.168.10.20',
        query: 'portal.netguard.lab',
        rcode: 'NOERROR',
        answers: ['192.168.20.10'],
        durationMs: 11,
      },
      evidence: [],
    },
    {
      contractVersion: EDGE_VERSION,
      executionId: 'exec-opi-dns-fail-05',
      commandId: 'cmd-opi-dns-05',
      auditId: 'audit-edge-users-01',
      testId: 'tc-opi-dns-05',
      nodeId: 'orangepi-zero3-01',
      vector: 'DNS_CHECK',
      status: 'COMPLETED',
      sequence: 4,
      occurredAt: '2026-11-18T23:55:10.000Z',
      verdict: 'FAIL',
      expectation: { rcode: 'NOERROR', answers: ['192.168.20.10'] },
      observations: [],
      dns: {
        server: '192.168.10.20',
        query: 'intranet-retired.netguard.lab',
        rcode: 'NXDOMAIN',
        answers: [],
        durationMs: 14,
        error: 'Dominio inexistente (NXDOMAIN) cuando se esperaba resolución A 192.168.20.10.',
      },
      evidence: [],
    },
    {
      contractVersion: EDGE_VERSION,
      executionId: 'exec-opi-tls-pass-06',
      commandId: 'cmd-opi-tls-06',
      auditId: 'audit-edge-users-01',
      testId: 'tc-opi-tls-06',
      nodeId: 'orangepi-zero3-01',
      vector: 'TLS_CHECK',
      status: 'COMPLETED',
      sequence: 4,
      occurredAt: '2026-11-18T23:56:00.000Z',
      verdict: 'PASS',
      expectation: { certificateVerified: true, minTlsVersion: 'TLSv1.3' },
      observations: [
        {
          port: 443,
          diagnostic: 'CONNECTED',
          durationMs: 32,
          firewallCorroborated: false,
          detail: 'Sesión TLSv1.3 negociada con certificado válido.',
        },
      ],
      tls: {
        hostname: 'portal.netguard.lab',
        version: 'TLSv1.3',
        certificateVerified: true,
        error: null,
      },
      evidence: [],
    },
    {
      contractVersion: EDGE_VERSION,
      executionId: 'exec-opi-tls-fail-07',
      commandId: 'cmd-opi-tls-07',
      auditId: 'audit-edge-mgmt-02',
      testId: 'tc-opi-tls-07',
      nodeId: 'orangepi-zero3-mgmt',
      vector: 'TLS_CHECK',
      status: 'COMPLETED',
      sequence: 4,
      occurredAt: '2026-11-18T23:57:00.000Z',
      verdict: 'FAIL',
      expectation: { certificateVerified: true, minTlsVersion: 'TLSv1.2' },
      observations: [
        {
          port: 8443,
          diagnostic: 'CONNECTED',
          durationMs: 41,
          firewallCorroborated: false,
          detail: 'Handshake TLS completado con fallo de validación de cadena CA / hostname.',
        },
      ],
      tls: {
        hostname: 'admin.netguard.lab',
        version: 'TLSv1.2',
        certificateVerified: false,
        error: 'x509: certificate signed by unknown authority / hostname mismatch',
      },
      evidence: [
        {
          evidenceId: 'pcap-opi-tls-07',
          executionId: 'exec-opi-tls-fail-07',
          nodeId: 'orangepi-zero3-mgmt',
          sha256: MOCK_PCAP_SHA256,
          sizeBytes: 24,
          mediaType: 'application/vnd.tcpdump.pcap',
          status: 'VERIFIED',
          createdAt: '2026-11-18T23:57:01.000Z',
        },
      ],
    },
  ];
}

export const MOCK_TOPOLOGY_RESPONSE: TopologyResponse = {
  nodes: [
    {
      id: 'SEGMENT:USERS',
      resourceId: 'USERS',
      kind: 'SEGMENT',
      label: 'Segmento USERS (VLAN 10)',
      type: 'INTERNAL',
      segmentId: null,
      status: null,
      cidr: '192.168.10.0/24',
    },
    {
      id: 'SEGMENT:MGMT',
      resourceId: 'MGMT',
      kind: 'SEGMENT',
      label: 'Segmento MGMT (VLAN 99)',
      type: 'MANAGEMENT',
      segmentId: null,
      status: null,
      cidr: '192.168.99.0/24',
    },
    {
      id: 'SEGMENT:DMZ',
      resourceId: 'DMZ',
      kind: 'SEGMENT',
      label: 'Segmento DMZ (VLAN 20)',
      type: 'RESTRICTED',
      segmentId: null,
      status: null,
      cidr: '192.168.20.0/24',
    },
    {
      id: 'ORANGE_PI:orangepi-zero3-01',
      resourceId: 'orangepi-zero3-01',
      kind: 'ORANGE_PI',
      label: 'orangepi-zero3-01 (Orange Pi Zero 3)',
      type: 'ORANGE_PI',
      segmentId: 'SEGMENT:USERS',
      logicalSegment: 'USERS',
      status: 'ACTIVE',
      ip: '192.168.10.50',
    },
    {
      id: 'ORANGE_PI:orangepi-zero3-mgmt',
      resourceId: 'orangepi-zero3-mgmt',
      kind: 'ORANGE_PI',
      label: 'orangepi-zero3-mgmt (Orange Pi Zero 3)',
      type: 'ORANGE_PI',
      segmentId: 'SEGMENT:MGMT',
      logicalSegment: 'MGMT',
      status: 'ACTIVE',
      ip: '192.168.99.15',
    },
    {
      id: 'ESP32:esp32-s3-01',
      resourceId: 'esp32-s3-01',
      kind: 'ESP32',
      label: 'esp32-s3-01 (ESP32-S3)',
      type: 'ESP32',
      segmentId: 'SEGMENT:USERS',
      logicalSegment: 'USERS',
      status: 'ACTIVE',
      ip: '192.168.10.12',
    },
    {
      id: 'ASSET:srv-web-dmz',
      resourceId: 'srv-web-dmz',
      kind: 'ASSET',
      label: 'Portal Web Corporativo',
      type: 'WEB_SERVER',
      segmentId: 'SEGMENT:DMZ',
      logicalSegment: 'DMZ',
      status: null,
      ip: '192.168.20.10',
    },
    {
      id: 'ASSET:dns-internal',
      resourceId: 'dns-internal',
      kind: 'ASSET',
      label: 'Servidor DNS Interno',
      type: 'DNS_SERVER',
      segmentId: 'SEGMENT:USERS',
      logicalSegment: 'USERS',
      status: null,
      ip: '192.168.10.20',
    },
  ],
  edges: [
    {
      id: 'edge-users-dmz',
      source: 'SEGMENT:USERS',
      target: 'SEGMENT:DMZ',
      relation: 'FIREWALL_ACL',
    },
    {
      id: 'edge-mgmt-dmz',
      source: 'SEGMENT:MGMT',
      target: 'SEGMENT:DMZ',
      relation: 'MGMT_ACCESS',
    },
    {
      id: 'edge-mgmt-users',
      source: 'SEGMENT:MGMT',
      target: 'SEGMENT:USERS',
      relation: 'SUPERVISES',
    },
  ],
};

/**
 * Estado en memoria para el stub de NG-EDGE durante la sesión del navegador.
 */
class EdgeMockStateStore {
  private nodes: EdgeNode[] = createInitialMockNodes();
  private executions: EdgeExecution[] = createInitialMockExecutions();
  private pendingTests = new Map<string, EdgeCreateTest>();

  getNodes(): EdgeNode[] {
    const nowIso = new Date().toISOString();
    return this.nodes.map((n) => (n.status === 'ACTIVE' ? { ...n, lastActivityAt: nowIso } : n));
  }

  getNodeDtos(): Record<string, unknown>[] {
    return this.getNodes().map((n) => ({
      node_id: n.nodeId,
      nodeId: n.nodeId,
      firmware_version: n.firmwareVersion,
      firmwareVersion: n.firmwareVersion,
      ip: n.ipAddress,
      ipAddress: n.ipAddress,
      logical_segment: n.logicalSegment,
      logicalSegment: n.logicalSegment,
      deviceType: n.deviceType,
      agentVersion: n.agentVersion,
      capabilities: n.capabilities,
      status: n.status,
      last_activity_at: n.lastActivityAt,
      lastActivityAt: n.lastActivityAt,
      error_reason: null,
      registered_at: '2026-11-18T08:00:00.000Z',
    }));
  }

  registerNode(reg: EdgeRegistration): EdgeNode {
    const node: EdgeNode = {
      nodeId: reg.nodeId,
      firmwareVersion: reg.firmwareVersion,
      ipAddress: reg.ipAddress,
      logicalSegment: reg.logicalSegment,
      deviceType: reg.deviceType,
      agentVersion: reg.agentVersion,
      capabilities: [...reg.capabilities],
      status: 'ACTIVE',
      lastActivityAt: new Date().toISOString(),
    };
    this.nodes = [node, ...this.nodes.filter((n) => n.nodeId !== node.nodeId)];
    return node;
  }

  getExecutions(): EdgeExecution[] {
    return [...this.executions];
  }

  createTest(body: EdgeCreateTest): { contractVersion: string; testId: string } {
    const testId = `tc-mock-${Date.now().toString(36)}`;
    this.pendingTests.set(testId, body);
    return { contractVersion: EDGE_VERSION, testId };
  }

  executeTest(testId: string, nodeId: string): EdgeExecution {
    const test = this.pendingTests.get(testId);
    const vector = test?.vector ?? 'TCP_CONNECT';
    const auditId = test?.auditId ?? 'audit-edge-01';
    const ports = test?.parameters?.ports?.length ? test.parameters.ports : [80];
    const execId = `exec-mock-${Date.now().toString(36)}`;
    const nowIso = new Date().toISOString();

    const execution: EdgeExecution = {
      contractVersion: EDGE_VERSION,
      executionId: execId,
      commandId: `cmd-${execId}`,
      auditId,
      testId,
      nodeId: test?.sourceNodeId ?? nodeId,
      vector,
      status: 'COMPLETED',
      sequence: 4,
      occurredAt: nowIso,
      verdict: 'PASS',
      expectation: test?.expectation ?? { access: 'ALLOWED' },
      observations: ports.map((port) => ({
        port,
        diagnostic: 'CONNECTED',
        durationMs: 19,
        firewallCorroborated: false,
        detail: `Observación simulada por stub NG-EDGE en puerto ${port}.`,
      })),
      ...(vector === 'DNS_CHECK'
        ? {
            dns: {
              server: test?.parameters?.dnsServer ?? '192.168.10.20',
              query: test?.parameters?.query ?? 'service.lab.invalid',
              rcode: String(test?.expectation?.['rcode'] ?? 'NOERROR'),
              answers: Array.isArray(test?.expectation?.['answers'])
                ? (test.expectation['answers'] as string[])
                : ['192.168.20.10'],
              durationMs: 12,
            },
          }
        : {}),
      ...(vector === 'TLS_CHECK'
        ? {
            tls: {
              hostname: test?.parameters?.hostname ?? 'service.lab.invalid',
              version: String(test?.expectation?.['minTlsVersion'] ?? 'TLSv1.3'),
              certificateVerified: test?.expectation?.['certificateVerified'] !== false,
              error: null,
            },
          }
        : {}),
      evidence: [
        {
          evidenceId: `pcap-${execId}`,
          executionId: execId,
          nodeId: test?.sourceNodeId ?? nodeId,
          sha256: MOCK_PCAP_SHA256,
          sizeBytes: 24,
          mediaType: 'application/vnd.tcpdump.pcap',
          status: 'VERIFIED',
          createdAt: nowIso,
        },
      ],
    };

    this.executions = [execution, ...this.executions];
    return execution;
  }
}

export const edgeMockStore = new EdgeMockStateStore();
