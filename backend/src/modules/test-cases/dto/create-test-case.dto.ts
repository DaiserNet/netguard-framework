import { IsEnum, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { ExpectedResult, TestVector } from '../../../generated/prisma/client';
import { SUPPORTED_AUDIT_VECTORS, type AuditCommandVector } from '../catalog/capabilities.catalog';

const ALL_CREATABLE_VECTORS = [
  ...new Set([...Object.values(TestVector), ...SUPPORTED_AUDIT_VECTORS]),
];

export class CreateTestCaseDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  auditId!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  sourceNodeId!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  targetId!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  protocol: string = 'TCP';

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(65535)
  port?: number;

  @IsIn(ALL_CREATABLE_VECTORS, {
    message: `vector debe ser uno de: ${ALL_CREATABLE_VECTORS.join(', ')}`,
  })
  vector!: TestVector | AuditCommandVector;

  @IsEnum(ExpectedResult)
  expectedResult!: ExpectedResult;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  templateId?: string;
}
