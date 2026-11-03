import { Type } from 'class-transformer';
import { IsDefined, IsIn, IsNotEmpty, IsString, MaxLength, ValidateNested } from 'class-validator';

export const TOPOLOGY_KINDS = ['SEGMENT', 'ASSET', 'ESP32'] as const;
export type TopologyKind = (typeof TOPOLOGY_KINDS)[number];

export class TopologyEndpointDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  id!: string;

  @IsIn(TOPOLOGY_KINDS)
  kind!: TopologyKind;
}

export class CreateEdgeDto {
  @IsDefined()
  @ValidateNested()
  @Type(() => TopologyEndpointDto)
  source!: TopologyEndpointDto;

  @IsDefined()
  @ValidateNested()
  @Type(() => TopologyEndpointDto)
  target!: TopologyEndpointDto;

  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  relation!: string;
}
