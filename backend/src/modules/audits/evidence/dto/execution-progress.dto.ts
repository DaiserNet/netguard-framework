import { Transform } from 'class-transformer';
import { IsIn, IsNotEmpty, IsOptional, IsString, Matches, MaxLength } from 'class-validator';

const UUID_REGEX = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const NODE_ID_REGEX = /^[a-zA-Z0-9_-]{3,50}$/;

export const ALLOWED_PROGRESS_STATUSES = ['RECEIVED', 'RUNNING', 'ERROR'] as const;
export type ExecutionProgressStatus = (typeof ALLOWED_PROGRESS_STATUSES)[number];

/**
 * DTO de validacion para reportes intermedios de ciclo de vida en
 * `netguard/nodes/+/result` y `netguard/nodes/+/error` (BE-08 / HU-042).
 */
export class ExecutionProgressDto {
  @IsString()
  @IsNotEmpty()
  @Matches(UUID_REGEX, {
    message: 'executionId debe ser un UUID valido',
  })
  executionId!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  @Matches(NODE_ID_REGEX, {
    message: 'nodeId debe contener entre 3 y 50 caracteres alfanumericos, guiones o guiones bajos',
  })
  nodeId!: string;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @IsIn(ALLOWED_PROGRESS_STATUSES, {
    message: 'status debe ser RECEIVED, RUNNING o ERROR',
  })
  status?: ExecutionProgressStatus;

  @IsOptional()
  timestamp?: string | number;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  vector?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  errorCode?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  error?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  errorReason?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  detail?: string;
}
