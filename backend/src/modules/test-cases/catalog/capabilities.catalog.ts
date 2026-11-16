import { NodeType } from '../../../generated/prisma/client';

export type EdgeCapability =
  | 'CONNECTIVITY'
  | 'TCP_CONNECT'
  | 'TCP_PORT_CHECK'
  | 'LIMITED_RECON'
  | 'DNS_CHECK'
  | 'TLS_CHECK'
  | 'PCAP';

export type AuditCommandVector =
  | 'CONNECTIVITY'
  | 'RECONNAISSANCE'
  | 'TLS_AUDIT'
  | 'TCP_CONNECT'
  | 'TCP_PORT_CHECK'
  | 'LIMITED_RECON'
  | 'DNS_CHECK'
  | 'TLS_CHECK'
  | 'PCAP';

export const ALLOWED_DNS_RECORD_TYPES = ['A', 'AAAA', 'CNAME', 'TXT', 'MX', 'PTR'] as const;
export type DnsRecordType = (typeof ALLOWED_DNS_RECORD_TYPES)[number];

export const DEFAULT_RECON_PORTS: readonly number[] = [22, 80, 443, 8080, 8443];
export const MAX_RECON_PORTS = 64;
export const MAX_CAPTURE_DURATION_SECONDS = 60;
export const MAX_PCAP_PACKETS = 1000;
export const MIN_COMMAND_TIMEOUT_MS = 100;
export const MAX_COMMAND_TIMEOUT_MS = 60000;
export const AUDIT_COMMAND_CONTRACT_VERSION = '1.0.0';

export interface VectorCapabilitySpec {
  readonly vector: AuditCommandVector;
  readonly canonicalCapability: EdgeCapability;
  readonly acceptedCapabilities: readonly string[];
  readonly supportedNodeTypes: readonly NodeType[];
  readonly defaultProtocol: 'TCP' | 'UDP' | 'DNS' | 'TLS';
  readonly defaultPort: number | null;
  readonly requiresSinglePort: boolean;
  readonly maxPortsCount: number;
  readonly minTimeoutMs: number;
  readonly maxTimeoutMs: number;
  readonly defaultTimeoutMs: number;
  readonly maxDurationSeconds: number;
  readonly maxPackets?: number;
  readonly description: string;
}

export const CAPABILITIES_CATALOG: Readonly<Record<AuditCommandVector, VectorCapabilitySpec>> = {
  TCP_CONNECT: {
    vector: 'TCP_CONNECT',
    canonicalCapability: 'TCP_CONNECT',
    acceptedCapabilities: ['TCP_CONNECT', 'CONNECTIVITY'],
    supportedNodeTypes: [NodeType.ESP32, NodeType.ORANGE_PI],
    defaultProtocol: 'TCP',
    defaultPort: 80,
    requiresSinglePort: true,
    maxPortsCount: 1,
    minTimeoutMs: MIN_COMMAND_TIMEOUT_MS,
    maxTimeoutMs: 30000,
    defaultTimeoutMs: 5000,
    maxDurationSeconds: 30,
    description: 'Verificacion de handshake TCP three-way hacia un puerto puntual autorizado.',
  },
  CONNECTIVITY: {
    vector: 'CONNECTIVITY',
    canonicalCapability: 'CONNECTIVITY',
    acceptedCapabilities: ['CONNECTIVITY', 'TCP_CONNECT'],
    supportedNodeTypes: [NodeType.ESP32, NodeType.ORANGE_PI],
    defaultProtocol: 'TCP',
    defaultPort: 80,
    requiresSinglePort: true,
    maxPortsCount: 1,
    minTimeoutMs: MIN_COMMAND_TIMEOUT_MS,
    maxTimeoutMs: 30000,
    defaultTimeoutMs: 5000,
    maxDurationSeconds: 30,
    description: 'Vector clasico de conectividad TCP para sondas NG-Micro (ESP32) y NG-Edge.',
  },
  TCP_PORT_CHECK: {
    vector: 'TCP_PORT_CHECK',
    canonicalCapability: 'TCP_PORT_CHECK',
    acceptedCapabilities: ['TCP_PORT_CHECK'],
    supportedNodeTypes: [NodeType.ORANGE_PI],
    defaultProtocol: 'TCP',
    defaultPort: 80,
    requiresSinglePort: false,
    maxPortsCount: MAX_RECON_PORTS,
    minTimeoutMs: MIN_COMMAND_TIMEOUT_MS,
    maxTimeoutMs: 30000,
    defaultTimeoutMs: 5000,
    maxDurationSeconds: 30,
    description: 'Inspeccion detallada de estado de puerto(s) TCP (open, closed/RST, filtered/timeout).',
  },
  LIMITED_RECON: {
    vector: 'LIMITED_RECON',
    canonicalCapability: 'LIMITED_RECON',
    acceptedCapabilities: ['LIMITED_RECON', 'RECONNAISSANCE'],
    supportedNodeTypes: [NodeType.ESP32, NodeType.ORANGE_PI],
    defaultProtocol: 'TCP',
    defaultPort: null,
    requiresSinglePort: false,
    maxPortsCount: MAX_RECON_PORTS,
    minTimeoutMs: MIN_COMMAND_TIMEOUT_MS,
    maxTimeoutMs: MAX_COMMAND_TIMEOUT_MS,
    defaultTimeoutMs: 15000,
    maxDurationSeconds: MAX_CAPTURE_DURATION_SECONDS,
    description: 'Reconocimiento acotado de puertos TCP autorizados sobre un activo de la topologia.',
  },
  RECONNAISSANCE: {
    vector: 'RECONNAISSANCE',
    canonicalCapability: 'LIMITED_RECON',
    acceptedCapabilities: ['LIMITED_RECON', 'RECONNAISSANCE'],
    supportedNodeTypes: [NodeType.ESP32, NodeType.ORANGE_PI],
    defaultProtocol: 'TCP',
    defaultPort: null,
    requiresSinglePort: false,
    maxPortsCount: MAX_RECON_PORTS,
    minTimeoutMs: MIN_COMMAND_TIMEOUT_MS,
    maxTimeoutMs: MAX_COMMAND_TIMEOUT_MS,
    defaultTimeoutMs: 15000,
    maxDurationSeconds: MAX_CAPTURE_DURATION_SECONDS,
    description: 'Alias retrocompatible de reconocimiento controlado de puertos TCP.',
  },
  DNS_CHECK: {
    vector: 'DNS_CHECK',
    canonicalCapability: 'DNS_CHECK',
    acceptedCapabilities: ['DNS_CHECK'],
    supportedNodeTypes: [NodeType.ORANGE_PI],
    defaultProtocol: 'DNS',
    defaultPort: 53,
    requiresSinglePort: false,
    maxPortsCount: 1,
    minTimeoutMs: MIN_COMMAND_TIMEOUT_MS,
    maxTimeoutMs: 15000,
    defaultTimeoutMs: 3000,
    maxDurationSeconds: 15,
    description: 'Verificacion de resolucion DNS interna, RCODE y aislamiento de nombres en NG-Edge.',
  },
  TLS_CHECK: {
    vector: 'TLS_CHECK',
    canonicalCapability: 'TLS_CHECK',
    acceptedCapabilities: ['TLS_CHECK', 'TLS_AUDIT'],
    supportedNodeTypes: [NodeType.ORANGE_PI],
    defaultProtocol: 'TLS',
    defaultPort: 443,
    requiresSinglePort: true,
    maxPortsCount: 1,
    minTimeoutMs: MIN_COMMAND_TIMEOUT_MS,
    maxTimeoutMs: 30000,
    defaultTimeoutMs: 8000,
    maxDurationSeconds: 30,
    description: 'Inspeccion de handshake TLS, version negociada y cadena de certificados X.509.',
  },
  TLS_AUDIT: {
    vector: 'TLS_AUDIT',
    canonicalCapability: 'TLS_CHECK',
    acceptedCapabilities: ['TLS_CHECK', 'TLS_AUDIT'],
    supportedNodeTypes: [NodeType.ESP32, NodeType.ORANGE_PI],
    defaultProtocol: 'TLS',
    defaultPort: 443,
    requiresSinglePort: true,
    maxPortsCount: 1,
    minTimeoutMs: MIN_COMMAND_TIMEOUT_MS,
    maxTimeoutMs: 30000,
    defaultTimeoutMs: 8000,
    maxDurationSeconds: 30,
    description: 'Alias retrocompatible de auditoria de certificados y cifrado TLS.',
  },
  PCAP: {
    vector: 'PCAP',
    canonicalCapability: 'PCAP',
    acceptedCapabilities: ['PCAP'],
    supportedNodeTypes: [NodeType.ORANGE_PI],
    defaultProtocol: 'TCP',
    defaultPort: null,
    requiresSinglePort: false,
    maxPortsCount: MAX_RECON_PORTS,
    minTimeoutMs: MIN_COMMAND_TIMEOUT_MS,
    maxTimeoutMs: MAX_COMMAND_TIMEOUT_MS,
    defaultTimeoutMs: 10000,
    maxDurationSeconds: MAX_CAPTURE_DURATION_SECONDS,
    maxPackets: MAX_PCAP_PACKETS,
    description: 'Captura forense acotada de paquetes en formato libpcap (.pcap) con filtro BPF.',
  },
};

export const SUPPORTED_AUDIT_VECTORS = Object.keys(CAPABILITIES_CATALOG) as readonly AuditCommandVector[];

export interface NodeCompatibilityCheckResult {
  readonly compatible: boolean;
  readonly requiredCapability: string;
  readonly reason?: string;
}

export interface VectorParametersValidationInput {
  readonly port?: number | null;
  readonly ports?: readonly number[];
  readonly timeoutMs?: number;
  readonly durationSeconds?: number;
  readonly domain?: string;
  readonly recordType?: string;
  readonly hostname?: string;
  readonly maxPackets?: number;
  readonly snaplen?: number;
  readonly pcapInterface?: string;
}

export interface VectorParametersValidationResult {
  readonly valid: boolean;
  readonly errors: string[];
}

export function isSupportedAuditVector(vector: string): vector is AuditCommandVector {
  return Object.prototype.hasOwnProperty.call(CAPABILITIES_CATALOG, vector);
}

export function getVectorSpec(vector: string): VectorCapabilitySpec | undefined {
  if (!isSupportedAuditVector(vector)) {
    return undefined;
  }
  return CAPABILITIES_CATALOG[vector];
}

/**
 * Verifica si una sonda fisica/edge soporta el vector solicitado segun sus capabilities declaradas.
 */
export function isNodeCompatibleWithVector(
  node: { nodeId: string; nodeType: NodeType; capabilities?: readonly string[] | null },
  vector: string,
): NodeCompatibilityCheckResult {
  const normalizedVector = vector.trim().toUpperCase();
  const spec = getVectorSpec(normalizedVector);

  if (!spec) {
    return {
      compatible: false,
      requiredCapability: normalizedVector,
      reason: `El vector '${vector}' no pertenece al catalogo formal de capacidades de NetGuard`,
    };
  }

  const rawCapabilities: readonly string[] = node.capabilities ?? [];
  const declaredCapabilities = rawCapabilities.map((c) => c.trim().toUpperCase());

  const hasCapability = spec.acceptedCapabilities.some((cap) =>
    declaredCapabilities.includes(cap.toUpperCase()),
  );

  if (!hasCapability) {
    return {
      compatible: false,
      requiredCapability: spec.canonicalCapability,
      reason: `Incompatibilidad de capabilities: La sonda '${node.nodeId}' (${node.nodeType}) no soporta el vector '${spec.vector}'. Se requiere la capability '${spec.canonicalCapability}', pero la sonda solo declara [${declaredCapabilities.join(', ')}]`,
    };
  }

  return {
    compatible: true,
    requiredCapability: spec.canonicalCapability,
  };
}

/**
 * Valida parametros especificos del vector (rangos de puertos, limites de duracion, DNS, TLS y PCAP).
 */
export function validateVectorParameters(
  vector: string,
  input: VectorParametersValidationInput,
): VectorParametersValidationResult {
  const errors: string[] = [];
  const spec = getVectorSpec(vector.trim().toUpperCase());

  if (!spec) {
    return {
      valid: false,
      errors: [`El vector '${vector}' no es reconocido por el motor de politicas`],
    };
  }

  if (input.timeoutMs !== undefined) {
    if (
      !Number.isInteger(input.timeoutMs) ||
      input.timeoutMs < spec.minTimeoutMs ||
      input.timeoutMs > MAX_COMMAND_TIMEOUT_MS
    ) {
      errors.push(
        `El parametro timeoutMs (${input.timeoutMs}) excede los limites permitidos (${spec.minTimeoutMs}..${MAX_COMMAND_TIMEOUT_MS} ms)`,
      );
    }
  }

  if (input.durationSeconds !== undefined) {
    if (
      !Number.isInteger(input.durationSeconds) ||
      input.durationSeconds < 1 ||
      input.durationSeconds > spec.maxDurationSeconds
    ) {
      errors.push(
        `La duracion solicitada (${input.durationSeconds}s) excede el limite maximo autorizado de ${spec.maxDurationSeconds}s para el vector ${spec.vector}`,
      );
    }
  }

  if (input.port !== undefined && input.port !== null) {
    if (!Number.isInteger(input.port) || input.port < 1 || input.port > 65535) {
      errors.push(`El puerto '${input.port}' no se encuentra en el rango TCP/UDP valido (1..65535)`);
    }
  }

  if (spec.requiresSinglePort && (input.port === undefined || input.port === null)) {
    errors.push(`El vector ${spec.vector} requiere un puerto destino valido (1..65535)`);
  }

  if (input.ports !== undefined) {
    if (input.ports.length === 0) {
      errors.push(`La lista de puertos 'ports' no puede estar vacia cuando se especifica`);
    } else {
      if (input.ports.length > spec.maxPortsCount) {
        errors.push(
          `La lista de puertos (${input.ports.length}) excede el alcance maximo autorizado (${spec.maxPortsCount} puertos)`,
        );
      }
      const invalidPort = input.ports.find((p) => !Number.isInteger(p) || p < 1 || p > 65535);
      if (invalidPort !== undefined) {
        errors.push(`El puerto '${invalidPort}' en la lista 'ports' es invalido (debe estar entre 1 y 65535)`);
      }
    }
  }

  if (spec.vector === 'DNS_CHECK') {
    if (input.domain !== undefined) {
      const trimmedDomain = input.domain.trim();
      if (
        !trimmedDomain ||
        trimmedDomain.length > 253 ||
        !/^[a-zA-Z0-9._-]+$/.test(trimmedDomain)
      ) {
        errors.push(`El dominio DNS '${input.domain}' tiene un formato invalido`);
      }
    }
    if (
      input.recordType !== undefined &&
      !ALLOWED_DNS_RECORD_TYPES.includes(input.recordType.toUpperCase() as DnsRecordType)
    ) {
      errors.push(
        `El tipo de registro DNS '${input.recordType}' no esta permitido. Valores admitidos: ${ALLOWED_DNS_RECORD_TYPES.join(', ')}`,
      );
    }
  }

  if (spec.vector === 'TLS_CHECK' || spec.vector === 'TLS_AUDIT') {
    if (input.hostname !== undefined) {
      const trimmedHost = input.hostname.trim();
      if (!trimmedHost || trimmedHost.length > 253 || /\s/.test(trimmedHost)) {
        errors.push(`El hostname TLS/SNI '${input.hostname}' es invalido`);
      }
    }
  }

  if (spec.vector === 'PCAP') {
    if (input.maxPackets !== undefined) {
      if (
        !Number.isInteger(input.maxPackets) ||
        input.maxPackets < 1 ||
        input.maxPackets > MAX_PCAP_PACKETS
      ) {
        errors.push(
          `El limite de paquetes PCAP (${input.maxPackets}) debe estar entre 1 y ${MAX_PCAP_PACKETS}`,
        );
      }
    }
    if (input.snaplen !== undefined) {
      if (!Number.isInteger(input.snaplen) || input.snaplen < 64 || input.snaplen > 65535) {
        errors.push(`El parametro snaplen (${input.snaplen}) debe estar entre 64 y 65535 bytes`);
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}
