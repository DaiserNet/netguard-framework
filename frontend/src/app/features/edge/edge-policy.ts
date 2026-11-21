import { Esp32Node } from '../nodes/models/node.model';
import { TestVector, ExpectedResult } from '../test-cases/models/test-case.model';
export const EDGE_VECTORS = [
  'TCP_CONNECT',
  'TCP_PORT_CHECK',
  'LIMITED_RECON',
  'DNS_CHECK',
  'TLS_CHECK',
  'PCAP',
] as const;
export type EdgeVector = (typeof EDGE_VECTORS)[number];
export const VECTOR_RULES: Record<
  EdgeVector,
  {
    aliases: string[];
    edgeOnly: boolean;
    protocol: string;
    port: number | null;
    maxTimeout: number;
  }
> = {
  TCP_CONNECT: {
    aliases: ['TCP_CONNECT', 'CONNECTIVITY'],
    edgeOnly: false,
    protocol: 'TCP',
    port: 80,
    maxTimeout: 30000,
  },
  TCP_PORT_CHECK: {
    aliases: ['TCP_PORT_CHECK'],
    edgeOnly: true,
    protocol: 'TCP',
    port: 80,
    maxTimeout: 30000,
  },
  LIMITED_RECON: {
    aliases: ['LIMITED_RECON', 'RECONNAISSANCE'],
    edgeOnly: false,
    protocol: 'TCP',
    port: null,
    maxTimeout: 60000,
  },
  DNS_CHECK: {
    aliases: ['DNS_CHECK'],
    edgeOnly: true,
    protocol: 'DNS',
    port: 53,
    maxTimeout: 15000,
  },
  TLS_CHECK: {
    aliases: ['TLS_CHECK', 'TLS_AUDIT'],
    edgeOnly: true,
    protocol: 'TLS',
    port: 443,
    maxTimeout: 30000,
  },
  PCAP: { aliases: ['PCAP'], edgeOnly: true, protocol: 'TCP', port: null, maxTimeout: 60000 },
};
export function supportsVector(node: Esp32Node, vector: EdgeVector): boolean {
  const rule = VECTOR_RULES[vector];
  return (
    (!rule.edgeOnly || node.nodeType === 'ORANGE_PI') &&
    rule.aliases.some((c) => node.capabilities?.map((x) => x.toUpperCase()).includes(c))
  );
}
export interface EdgeDraft {
  auditId: string;
  nodeId: string;
  targetId: string;
  vector: EdgeVector;
  expectedResult: ExpectedResult;
  port: number | null;
  ports: string;
  timeoutMs: number;
  domain: string;
  recordType: string;
  tlsHostname: string;
  verifyCertificate: boolean;
  durationSeconds: number;
  maxPackets: number;
  pcapFilter: string;
  interface: string;
  snaplen: number;
}
export interface EdgeCommand {
  nodeId: string;
  vector: TestVector;
  timeoutMs: number;
  port?: number;
  ports?: number[];
  domain?: string;
  recordType?: string;
  tlsHostname?: string;
  verifyCertificate?: boolean;
  durationSeconds?: number;
  maxPackets?: number;
  pcapFilter?: string;
  interface?: string;
  snaplen?: number;
}
function integer(value: number, min: number, max: number, label: string): number {
  if (!Number.isInteger(value) || value < min || value > max)
    throw new Error(`${label}: utiliza un entero entre ${min} y ${max}.`);
  return value;
}
export function buildEdgeCommand(d: EdgeDraft, node: Esp32Node): EdgeCommand {
  if (node.nodeId !== d.nodeId || node.status !== 'ACTIVE' || !supportsVector(node, d.vector))
    throw new Error(
      'La sonda debe estar activa y declarar la capacidad seleccionada. Actualiza el inventario.',
    );
  if (!d.auditId.trim() || d.auditId.trim().length > 100 || !d.targetId)
    throw new Error('Indica una auditoría y un activo registrado.');
  const result: EdgeCommand = {
    nodeId: d.nodeId,
    vector: d.vector,
    timeoutMs: integer(d.timeoutMs, 100, VECTOR_RULES[d.vector].maxTimeout, 'Tiempo de espera'),
  };
  if (d.vector === 'TCP_CONNECT' || d.vector === 'TLS_CHECK')
    result.port = integer(Number(d.port), 1, 65535, 'Puerto');
  if (d.vector === 'TCP_PORT_CHECK' || d.vector === 'LIMITED_RECON') {
    const ports = d.ports
      .trim()
      .split(/[\s,]+/)
      .map(Number);
    if (ports.length > 64 || !d.ports.trim())
      throw new Error('Indica de 1 a 64 puertos separados por comas.');
    result.ports = [...new Set(ports.map((p) => integer(p, 1, 65535, 'Puerto')))];
  }
  if (d.vector === 'DNS_CHECK') {
    if (
      !d.domain.trim() ||
      d.domain.trim().length > 253 ||
      !/^[a-zA-Z0-9._-]+$/.test(d.domain.trim())
    )
      throw new Error('Indica un dominio DNS de hasta 253 caracteres.');
    if (!['A', 'AAAA', 'CNAME', 'TXT', 'MX', 'PTR'].includes(d.recordType))
      throw new Error('Selecciona un tipo de registro DNS válido.');
    result.domain = d.domain.trim();
    result.recordType = d.recordType;
  }
  if (d.vector === 'TLS_CHECK') {
    if (
      !d.tlsHostname.trim() ||
      d.tlsHostname.trim().length > 253 ||
      /\s/.test(d.tlsHostname.trim())
    )
      throw new Error('Indica el nombre TLS/SNI de hasta 253 caracteres.');
    result.tlsHostname = d.tlsHostname.trim();
    result.verifyCertificate = d.verifyCertificate;
  }
  if (d.vector === 'PCAP') {
    result.durationSeconds = integer(d.durationSeconds, 1, 60, 'Duración');
    result.maxPackets = integer(d.maxPackets, 1, 1000, 'Paquetes');
    result.snaplen = integer(d.snaplen, 64, 65535, 'Snaplen');
    if (d.pcapFilter.length > 255 || d.interface.length > 50)
      throw new Error('El filtro admite 255 caracteres y la interfaz 50.');
    if (d.pcapFilter.trim()) result.pcapFilter = d.pcapFilter.trim();
    if (d.interface.trim()) result.interface = d.interface.trim();
  }
  return result;
}
