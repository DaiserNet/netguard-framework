import { Transform } from 'class-transformer';
import {
  IsArray,
  IsEnum,
  IsIP,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import { NodeType } from '../../../generated/prisma/client';

export class RegisterNodeDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  @Matches(/^[a-zA-Z0-9_-]{3,50}$/, {
    message: 'nodeId debe contener entre 3 y 50 caracteres alfanumericos, guiones o guiones bajos',
  })
  nodeId!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  firmwareVersion!: string;

  @Transform(({ obj, value }: { obj: Record<string, unknown>; value: unknown }) => value ?? obj.ip)
  @IsString()
  @IsNotEmpty()
  @IsIP('4', { message: 'ipAddress debe ser una direccion IPv4 valida' })
  ipAddress!: string;

  @Transform(({ obj, value }: { obj: Record<string, unknown>; value: unknown }) => value ?? obj.segmentId ?? obj.logical_segment)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  logicalSegment!: string;

  @IsOptional()
  @IsEnum(NodeType, { message: 'nodeType debe ser ESP32 o ORANGE_PI' })
  nodeType?: NodeType;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  capabilities?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(50)
  architecture?: string;

  @IsOptional()
  @IsString()
  registeredAt?: string;

  // Alias retrocompatibles
  @IsOptional()
  @IsString()
  ip?: string;

  @IsOptional()
  @IsString()
  segmentId?: string;

  @IsOptional()
  @IsString()
  logical_segment?: string;
}
