import { Transform } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, IsString, Length, Max, Min } from 'class-validator';
import { ExpectedResult } from '../../../domain/enums/expected-result';
import { TestVector } from '../../../domain/enums/test-vector';
import {
  MAX_IDENTIFIER_LENGTH,
  MAX_NODE_ID_LENGTH,
  MAX_PORT,
  MAX_PROTOCOL_LENGTH,
  MIN_PORT,
} from '../../../domain/test-case-validation';
import type { CreateTestCaseCommand } from '../../../application/commands/create-test-case.command';

export class CreateTestCaseDto {
  @Transform(({ obj, value }: { obj: Record<string, unknown>; value: unknown }) => value ?? obj.audit_id)
  @IsString()
  @Length(1, MAX_IDENTIFIER_LENGTH)
  auditId!: string;

  @Transform(({ obj, value }: { obj: Record<string, unknown>; value: unknown }) => value ?? obj.source_node_id)
  @IsString()
  @Length(1, MAX_NODE_ID_LENGTH)
  sourceNodeId!: string;

  @Transform(({ obj, value }: { obj: Record<string, unknown>; value: unknown }) => value ?? obj.target_id)
  @IsString()
  @Length(1, MAX_IDENTIFIER_LENGTH)
  targetId!: string;

  @IsString()
  @Length(1, MAX_PROTOCOL_LENGTH)
  protocol!: string;

  @IsOptional()
  @IsInt()
  @Min(MIN_PORT)
  @Max(MAX_PORT)
  port?: number | null;

  @IsEnum(TestVector)
  vector!: TestVector;

  @Transform(({ obj, value }: { obj: Record<string, unknown>; value: unknown }) => value ?? obj.expected_result)
  @IsEnum(ExpectedResult)
  expectedResult!: ExpectedResult;

  // Optional snake_case aliases to accept both naming conventions without whitelist rejection
  @IsOptional()
  @IsString()
  audit_id?: string;

  @IsOptional()
  @IsString()
  source_node_id?: string;

  @IsOptional()
  @IsString()
  target_id?: string;

  @IsOptional()
  @IsEnum(ExpectedResult)
  expected_result?: ExpectedResult;

  toCommand(): CreateTestCaseCommand {
    return {
      auditId: this.auditId,
      sourceNodeId: this.sourceNodeId,
      targetId: this.targetId,
      protocol: this.protocol,
      port: this.port ?? null,
      vector: this.vector,
      expectedResult: this.expectedResult,
    };
  }
}
