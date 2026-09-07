import { Type } from 'class-transformer';
import { IsDefined, IsEnum, IsIP, IsOptional, IsString, Length, ValidateNested } from 'class-validator';
import { TopologyKind } from '../../../domain/logical-topology';
export class CreateSegmentDto {
  @IsString() @Length(1, 100) id!: string;
  @IsString() @Length(1, 100) name!: string;
  @IsOptional() @IsString() @Length(1, 50) cidr?: string | null;
  @IsOptional() @IsString() @Length(1, 50) type?: string | null;
}
export class CreateAssetDto {
  @IsString() @Length(1, 100) id!: string;
  @IsString() @Length(1, 100) name!: string;
  @IsString() @Length(1, 50) type!: string;
  @IsOptional() @IsIP() ip?: string | null;
  @IsString() @Length(1, 100) segmentId!: string;
}
export class TopologyEndpointDto {
  @IsString() @Length(1, 100) id!: string;
  @IsEnum(TopologyKind) kind!: TopologyKind;
}
export class CreateEdgeDto {
  @IsDefined() @ValidateNested() @Type(() => TopologyEndpointDto) source!: TopologyEndpointDto;
  @IsDefined() @ValidateNested() @Type(() => TopologyEndpointDto) target!: TopologyEndpointDto;
  @IsString() @Length(1, 50) relation!: string;
}
