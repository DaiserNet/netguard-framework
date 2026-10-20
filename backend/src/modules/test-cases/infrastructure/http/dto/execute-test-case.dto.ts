import { IsString, Length, Matches, ValidateIf } from 'class-validator';
import { NODE_ID_MAX_LENGTH, NODE_ID_PATTERN } from '../../../../nodes/domain/node-registration';

export class ExecuteTestCaseDto {
  @ValidateIf((_object: unknown, value: unknown) => value !== undefined)
  @IsString()
  @Length(1, NODE_ID_MAX_LENGTH)
  @Matches(NODE_ID_PATTERN)
  nodeId?: string;
}
