import { IsEnum, IsInt, IsNotEmpty, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { ExpectedResult, TestVector } from '../../../generated/prisma/client';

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

  @IsEnum(TestVector)
  vector!: TestVector;

  @IsEnum(ExpectedResult)
  expectedResult!: ExpectedResult;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  templateId?: string;
}
