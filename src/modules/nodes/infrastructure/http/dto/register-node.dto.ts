import { IsIP, IsString, Length, Matches, MaxLength } from 'class-validator';
import {
  FIRMWARE_VERSION_MAX_LENGTH,
  LOGICAL_SEGMENT_MAX_LENGTH,
  NODE_ID_MAX_LENGTH,
  NODE_ID_PATTERN,
  REGISTRATION_LABEL_PATTERN,
  UNSCOPED_IP_PATTERN,
} from '../../../domain/node-registration';

export class RegisterNodeDto {
  @IsString()
  @Length(1, NODE_ID_MAX_LENGTH)
  @Matches(NODE_ID_PATTERN)
  node_id!: string;

  @IsString()
  @Length(1, FIRMWARE_VERSION_MAX_LENGTH)
  @Matches(REGISTRATION_LABEL_PATTERN)
  firmware_version!: string;

  @IsString()
  @MaxLength(45)
  @IsIP()
  @Matches(UNSCOPED_IP_PATTERN)
  ip!: string;

  @IsString()
  @Length(1, LOGICAL_SEGMENT_MAX_LENGTH)
  @Matches(REGISTRATION_LABEL_PATTERN)
  logical_segment!: string;
}
