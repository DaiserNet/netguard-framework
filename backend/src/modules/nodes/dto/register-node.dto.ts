import { Transform } from 'class-transformer';
import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

export class RegisterNodeDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  nodeId!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  firmwareVersion!: string;

  @Transform(({ obj, value }: { obj: Record<string, unknown>; value: unknown }) => value ?? obj.ip)
  @IsString()
  @IsNotEmpty()
  ipAddress!: string;

  @Transform(({ obj, value }: { obj: Record<string, unknown>; value: unknown }) => value ?? obj.segmentId ?? obj.logical_segment)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  logicalSegment!: string;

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
