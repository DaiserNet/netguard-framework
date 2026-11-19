import { IsEnum, IsOptional, IsString } from 'class-validator';
import { TestVector } from '../../../generated/prisma/client';

export class TestCaseQueryDto {
  @IsOptional()
  @IsString()
  auditId?: string;

  @IsOptional()
  @IsString()
  sourceNodeId?: string;

  @IsOptional()
  @IsString()
  targetId?: string;

  @IsOptional()
  @IsEnum(TestVector)
  vector?: TestVector;
}
