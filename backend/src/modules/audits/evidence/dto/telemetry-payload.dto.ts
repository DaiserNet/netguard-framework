import { IsEnum, IsInt, IsNotEmpty, IsObject, IsOptional, IsString, IsUUID } from 'class-validator';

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

export class TelemetryMetricsDto {
  rttMs?: number;
  openPorts?: number[];
  banner?: string;
  tlsDetails?: Record<string, unknown>;
}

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
}
