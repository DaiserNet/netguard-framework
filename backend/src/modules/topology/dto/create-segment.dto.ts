import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

export class CreateSegmentDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  id!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  cidr?: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  type?: string;
}
