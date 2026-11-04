import { IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

export class ExecuteTestCaseDto {
  @IsOptional()
  @IsString()
  @MaxLength(50)
  nodeId?: string;

  @IsOptional()
  @IsInt()
  @Min(1000)
  @Max(60000)
  timeoutMs?: number;
}
