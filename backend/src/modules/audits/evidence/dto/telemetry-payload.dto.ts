import {
  IsArray,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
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
 * Metricas detalladas de telemetria reportadas por sondas ESP32 u Orange Pi (BE-01 / BE-05).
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
  @IsObject()
  dnsDetails?: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  tlsDetails?: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  pcapEvidence?: Record<string, unknown>;
}

/**
 * Payload formal de telemetria reportado en `netguard/nodes/{nodeId}/telemetry` (BE-05 / NE-37).
 */
export class TelemetryPayloadDto {
  @IsUUID()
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
