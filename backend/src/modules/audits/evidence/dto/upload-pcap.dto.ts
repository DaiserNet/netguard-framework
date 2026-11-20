import { Transform } from 'class-transformer';
import { IsNotEmpty, IsOptional, IsString, Matches, MaxLength } from 'class-validator';

const UUID_REGEX = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const NODE_ID_REGEX = /^[a-zA-Z0-9_-]{3,50}$/;
const SHA256_REGEX = /^[a-fA-F0-9]{64}$/;

/**
 * DTO de validacion para la carga autenticada de capturas binarias PCAP (BE-07 / NE-78).
 */
export class UploadPcapDto {
  @IsString()
  @IsNotEmpty()
  @Matches(UUID_REGEX, {
    message: 'executionId debe ser un identificador UUID valido',
  })
  executionId!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  @Matches(NODE_ID_REGEX, {
    message: 'nodeId debe contener entre 3 y 50 caracteres alfanumericos, guiones o guiones bajos',
  })
  nodeId!: string;

  @Transform(({ obj, value }: { obj: Record<string, unknown>; value: unknown }) => {
    const raw = value ?? obj.sha256 ?? obj.pcapSha256;
    return typeof raw === 'string' ? raw.trim().toLowerCase() : raw;
  })
  @IsString()
  @IsNotEmpty()
  @Matches(SHA256_REGEX, {
    message: 'sha256Hash debe ser un digest hexadecimal SHA-256 valido de 64 caracteres',
  })
  sha256Hash!: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  fileName?: string;

  @IsOptional()
  @IsString()
  sha256?: string;

  @IsOptional()
  @IsString()
  pcapSha256?: string;
}
