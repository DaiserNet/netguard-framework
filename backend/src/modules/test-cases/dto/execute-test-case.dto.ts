import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  ALLOWED_DNS_RECORD_TYPES,
  MAX_CAPTURE_DURATION_SECONDS,
  MAX_COMMAND_TIMEOUT_MS,
  MAX_PCAP_PACKETS,
  MAX_RECON_PORTS,
  MIN_COMMAND_TIMEOUT_MS,
  SUPPORTED_AUDIT_VECTORS,
  type AuditCommandVector,
  type DnsRecordType,
} from '../catalog/capabilities.catalog';

export class DnsQueryParametersDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(253)
  domain!: string;

  @IsOptional()
  @IsIn(ALLOWED_DNS_RECORD_TYPES)
  recordType?: DnsRecordType;
}

export class PcapConfigParametersDto {
  @IsOptional()
  @IsString()
  @MaxLength(50)
  interface?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  filter?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(MAX_PCAP_PACKETS)
  packetCount?: number;

  @IsOptional()
  @IsInt()
  @Min(64)
  @Max(65535)
  snaplen?: number;
}

export class ExecuteTestCaseParametersDto {
  @IsOptional()
  @IsInt()
  @Min(MIN_COMMAND_TIMEOUT_MS)
  @Max(MAX_COMMAND_TIMEOUT_MS)
  timeoutMs?: number;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_RECON_PORTS)
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(65535, { each: true })
  ports?: number[];

  @IsOptional()
  @ValidateNested()
  @Type(() => DnsQueryParametersDto)
  dnsQuery?: DnsQueryParametersDto;

  @IsOptional()
  @IsString()
  @MaxLength(253)
  tlsHostname?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => PcapConfigParametersDto)
  pcapConfig?: PcapConfigParametersDto;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  dnsServer?: string;

  @IsOptional()
  @IsBoolean()
  verifyCertificate?: boolean;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(MAX_CAPTURE_DURATION_SECONDS)
  durationSeconds?: number;
}

export class ExecuteTestCaseDto {
  @IsOptional()
  @IsString()
  @MaxLength(50)
  nodeId?: string;

  @IsOptional()
  @IsIn(SUPPORTED_AUDIT_VECTORS, {
    message: `vector debe ser uno de: ${SUPPORTED_AUDIT_VECTORS.join(', ')}`,
  })
  vector?: AuditCommandVector;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  targetId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  protocol?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(65535)
  port?: number;

  @IsOptional()
  @IsInt()
  @Min(MIN_COMMAND_TIMEOUT_MS)
  @Max(MAX_COMMAND_TIMEOUT_MS)
  timeoutMs?: number;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_RECON_PORTS)
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(65535, { each: true })
  ports?: number[];

  @IsOptional()
  @IsString()
  @MaxLength(100)
  dnsServer?: string;

  @IsOptional()
  @IsString()
  @MaxLength(253)
  domain?: string;

  @IsOptional()
  @IsIn(ALLOWED_DNS_RECORD_TYPES)
  recordType?: DnsRecordType;

  @IsOptional()
  @IsString()
  @MaxLength(253)
  hostname?: string;

  @IsOptional()
  @IsString()
  @MaxLength(253)
  sni?: string;

  @IsOptional()
  @IsString()
  @MaxLength(253)
  tlsHostname?: string;

  @IsOptional()
  @IsBoolean()
  verifyCertificate?: boolean;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(MAX_CAPTURE_DURATION_SECONDS)
  durationSeconds?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(MAX_CAPTURE_DURATION_SECONDS)
  captureDurationSeconds?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(MAX_PCAP_PACKETS)
  maxPackets?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(MAX_PCAP_PACKETS)
  packetCount?: number;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  pcapFilter?: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  interface?: string;

  @IsOptional()
  @IsInt()
  @Min(64)
  @Max(65535)
  snaplen?: number;

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => ExecuteTestCaseParametersDto)
  parameters?: ExecuteTestCaseParametersDto;
}
