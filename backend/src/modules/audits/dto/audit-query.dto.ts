import { Transform, Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

const ALLOWED_NODE_TYPES = ['ESP32', 'ORANGE_PI'] as const;
const ALLOWED_VERDICTS = ['PASS', 'FAIL', 'ERROR'] as const;
const ALLOWED_EVALUATION_FILTERS = ['PASS', 'FAIL', 'ERROR', 'ALL'] as const;

export class AuditQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  auditId?: string;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @IsString()
  @MaxLength(50)
  status?: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  sourceNodeId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  nodeId?: string;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @IsIn(ALLOWED_NODE_TYPES, {
    message: 'nodeType debe ser ESP32 u ORANGE_PI',
  })
  nodeType?: 'ESP32' | 'ORANGE_PI';

  @IsOptional()
  @IsString()
  @MaxLength(100)
  targetId?: string;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @IsString()
  @MaxLength(50)
  vector?: string;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @IsIn(ALLOWED_VERDICTS, {
    message: 'verdict debe ser PASS, FAIL o ERROR',
  })
  verdict?: 'PASS' | 'FAIL' | 'ERROR';

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @IsIn(ALLOWED_VERDICTS, {
    message: 'result debe ser PASS, FAIL o ERROR',
  })
  result?: 'PASS' | 'FAIL' | 'ERROR';

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @IsIn(ALLOWED_EVALUATION_FILTERS)
  evaluation?: 'PASS' | 'FAIL' | 'ERROR' | 'ALL';

  @IsOptional()
  @IsString()
  from?: string;

  @IsOptional()
  @IsString()
  to?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  pageSize?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;
}
