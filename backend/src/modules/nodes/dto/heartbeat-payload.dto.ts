import { Type } from 'class-transformer';
import {
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { NodeStatus } from '../../../generated/prisma/client';

/**
 * Metricas operativas de salud reportadas en el heartbeat de la sonda (BE-01 / BE-03).
 * Soporta tanto telemetria de microcontrolador ESP32 (NG-Micro) como Linux SBC Orange Pi (NG-Edge).
 */
export class HeartbeatMetricsDto {
  @IsOptional()
  @IsNumber()
  @Min(0)
  freeHeapBytes?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  cpuUsagePercent?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  memoryUsedBytes?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  memoryTotalBytes?: number;

  @IsOptional()
  @IsNumber()
  temperatureCelsius?: number;
}

/**
 * DTO de validacion para mensajes MQTT en el topico `netguard/nodes/+/heartbeat` (BE-03 / NE-74).
 * Alineado con el contrato JSON Schema `contracts/nodes/heartbeat.schema.json`.
 */
export class HeartbeatPayloadDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  @Matches(/^[a-zA-Z0-9_-]{3,50}$/, {
    message: 'nodeId debe contener entre 3 y 50 caracteres alfanumericos, guiones o guiones bajos',
  })
  nodeId!: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  firmwareVersion?: string;

  @IsOptional()
  @IsEnum(NodeStatus, {
    message: 'status debe ser uno de: ACTIVE, EXECUTING, ERROR, INACTIVE',
  })
  status?: NodeStatus;

  @IsOptional()
  timestamp?: string | number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  uptimeMs?: number;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  errorReason?: string | null;

  @IsOptional()
  @ValidateNested()
  @Type(() => HeartbeatMetricsDto)
  metrics?: HeartbeatMetricsDto;

  // Alias planos opcionales para metricas de ESP32 / Orange Pi
  @IsOptional()
  @IsNumber()
  @Min(0)
  freeHeapBytes?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  cpuUsagePercent?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  memoryUsedBytes?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  memoryTotalBytes?: number;

  @IsOptional()
  @IsNumber()
  temperatureCelsius?: number;
}
