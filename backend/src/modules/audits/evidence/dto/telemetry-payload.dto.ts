import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export enum TelemetryStatus {
  SUCCESS = 'SUCCESS',
  TIMEOUT = 'TIMEOUT',
  REFUSED = 'REFUSED',
  UNREACHABLE = 'UNREACHABLE',
  ERROR = 'ERROR',
}

export enum ObservedResult {
  ALLOWED = 'ALLOWED',
  BLOCKED = 'BLOCKED',
  UNREACHABLE = 'UNREACHABLE',
}

/**
 * Observacion individual por puerto para escaneos LIMITED_RECON / TCP_PORT_CHECK (BE-05 / EDGE-06).
 */
export class PortObservationDto {
  @IsInt()
  @IsNotEmpty()
  port!: number;

  @IsString()
  @IsNotEmpty()
  status!: string; // 'OPEN' | 'CLOSED' | 'FILTERED' | 'ERROR'

  @IsOptional()
  @IsString()
  observedResult?: string; // 'ALLOWED' | 'BLOCKED'

  @IsOptional()
  @IsInt()
  durationMs?: number;

  @IsOptional()
  @IsNumber()
  rttMs?: number;

  @IsOptional()
  @IsString()
  banner?: string;

  @IsOptional()
  @IsString()
  error?: string;

  @IsOptional()
  @IsString()
  rawDiagnostic?: string; // 'SYN_ACK' | 'TCP_RST' | 'TIMEOUT_DROP' | 'HOST_UNREACHABLE'
}

/**
 * Metricas y respuestas tecnicas de resolucion de nombres DNS_CHECK (BE-06 / EDGE-07).
 */
export class DnsDetailsDto {
  @IsOptional()
  @IsString()
  queryDomain?: string;

  @IsOptional()
  @IsString()
  server?: string;

  @IsOptional()
  @IsString()
  queryType?: string; // e.g. 'A', 'AAAA', 'CNAME'

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  resolvedIps?: string[];

  @IsOptional()
  @IsString()
  responseCode?: string; // e.g. 'NOERROR', 'NXDOMAIN', 'SERVFAIL', 'REFUSED', 'TIMEOUT'

  @IsOptional()
  @IsBoolean()
  authoritative?: boolean;

  @IsOptional()
  answers?: unknown;

  @IsOptional()
  @IsNumber()
  rttMs?: number;

  @IsOptional()
  @IsString()
  error?: string;
}

/**
 * Metricas y datos forenses de negociacion segura TLS_CHECK / TLS_AUDIT (BE-06 / EDGE-08).
 */
export class TlsDetailsDto {
  @IsOptional()
  @IsString()
  hostname?: string;

  @IsOptional()
  @IsInt()
  port?: number;

  @IsOptional()
  @IsString()
  tlsVersion?: string; // e.g. 'TLSv1.3', 'TLSv1.2'

  @IsOptional()
  @IsString()
  cipherSuite?: string; // e.g. 'TLS_AES_256_GCM_SHA384'

  @IsOptional()
  @IsString()
  peerCertificateSubject?: string;

  @IsOptional()
  @IsString()
  peerCertificateIssuer?: string;

  @IsOptional()
  @IsString()
  validUntil?: string;

  @IsOptional()
  @IsBoolean()
  handshakeSuccessful?: boolean;

  @IsOptional()
  @IsBoolean()
  certificateValid?: boolean;

  @IsOptional()
  @IsString()
  validationError?: string;

  @IsOptional()
  @IsString()
  error?: string;
}

/**
 * Metricas detalladas de telemetria reportadas por sondas ESP32 u Orange Pi (BE-01 / BE-05 / BE-06).
 */
export class TelemetryMetricsDto {
  @IsOptional()
  @IsNumber()
  rttMs?: number;

  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  openPorts?: number[];

  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  closedPorts?: number[];

  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  filteredPorts?: number[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PortObservationDto)
  portObservations?: PortObservationDto[];

  @IsOptional()
  @IsString()
  banner?: string;

  @IsOptional()
  @IsString()
  rawDiagnostic?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => DnsDetailsDto)
  dnsDetails?: DnsDetailsDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => TlsDetailsDto)
  tlsDetails?: TlsDetailsDto;

  @IsOptional()
  @IsObject()
  pcapEvidence?: Record<string, unknown>;
}

/**
 * Payload formal de telemetria reportado en `netguard/nodes/{nodeId}/telemetry` (BE-05 / NE-37).
 */
export class TelemetryPayloadDto {
  @Matches(/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/, {
    message: 'executionId must be a UUID',
  })
  @IsNotEmpty()
  executionId!: string;

  @IsString()
  @IsNotEmpty()
  nodeId!: string;

  @IsString()
  @IsNotEmpty()
  targetId!: string;

  @IsNotEmpty()
  timestamp!: string | number;

  @IsEnum(TelemetryStatus)
  status!: TelemetryStatus;

  @IsOptional()
  @IsEnum(ObservedResult)
  observedResult?: ObservedResult;

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => TelemetryMetricsDto)
  metrics?: TelemetryMetricsDto;

  @IsOptional()
  @IsString()
  error?: string;

  @IsOptional()
  @IsInt()
  durationMs?: number;

  @IsOptional()
  @IsString()
  vector?: string;

  @IsOptional()
  @IsString()
  targetIp?: string;

  @IsOptional()
  @IsInt()
  port?: number;

  @IsOptional()
  @IsString()
  diagnostic?: string;
}
