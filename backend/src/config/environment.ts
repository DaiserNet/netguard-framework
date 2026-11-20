import { plainToInstance, Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, Max, Min, validateSync } from 'class-validator';

/**
 * Esquema fuertemente tipado de Variables de Entorno del Backend.
 * Utiliza class-validator para aplicar el principio Fail-Fast durante el arranque del sistema.
 */
export class Environment {
  @IsIn(['development', 'test', 'production'])
  NODE_ENV = 'development';

  @IsString()
  @IsNotEmpty()
  HOST = '127.0.0.1';

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' && value.trim() !== '' ? Number(value) : value,
  )
  @IsInt()
  @Min(1)
  @Max(65535)
  PORT = 3000;

  @IsString()
  @IsNotEmpty()
  DATABASE_URL!: string;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' && value.trim() !== '' ? Number(value) : value,
  )
  @IsInt()
  @Min(1)
  @Max(60000)
  DATABASE_TIMEOUT_MS = 5000;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' && value.trim() !== '' ? Number(value) : value,
  )
  @IsInt()
  @Min(1000)
  @Max(86400000)
  NODE_HEARTBEAT_TIMEOUT_MS = 15000;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' && value.trim() !== '' ? Number(value) : value,
  )
  @IsInt()
  @Min(500)
  @Max(86400000)
  NODE_HEARTBEAT_CHECK_INTERVAL_MS = 5000;

  @IsString()
  CORS_ORIGINS = 'http://localhost:4200';

  @Transform(({ value }: { value: unknown }) => (value === 'true' ? true : value === 'false' ? false : value))
  @IsBoolean()
  MQTT_ENABLED = false;

  @IsString()
  MQTT_URL = 'mqtts://localhost:8883';

  @IsString()
  @IsNotEmpty()
  MQTT_CLIENT_ID = 'netguard-api-local';

  @IsOptional()
  @IsString()
  MQTT_CA_PATH?: string;

  @IsOptional()
  @IsString()
  MQTT_CERT_PATH?: string;

  @IsOptional()
  @IsString()
  MQTT_KEY_PATH?: string;

  @IsOptional()
  @IsString()
  MQTT_USERNAME?: string;

  @IsOptional()
  @IsString()
  MQTT_PASSWORD?: string;

  @IsString()
  @IsNotEmpty()
  JWT_SECRET!: string;

  @IsString()
  @IsNotEmpty()
  JWT_EXPIRES_IN = '8h';

  @IsOptional()
  @IsString()
  PCAP_STORAGE_DIR = 'storage/pcap';
}

/**
 * Convierte strings de duración tipo '3600s', '1h', '7d' a segundos enteros.
 */
export function parseDurationToSeconds(duration: string): number {
  const match = duration.trim().match(/^(\d+)([smhd]?)$/);
  if (!match || !match[1]) throw new Error('JWT_EXPIRES_IN debe ser una duración válida (ej: 3600s, 1h)');
  const val = parseInt(match[1], 10);
  const unit = match[2];
  const multiplier = unit === 'd' ? 86400 : unit === 'h' ? 3600 : unit === 'm' ? 60 : 1;
  const total = val * multiplier;
  if (!Number.isSafeInteger(total) || total <= 0 || total > 2147483647) {
    throw new Error('JWT_EXPIRES_IN fuera del rango permitido');
  }
  return total;
}

/**
 * Parsea y sanitiza orígenes CORS separados por comas.
 */
export function parseOrigins(value: string): string[] {
  return value.split(',').map((origin) => origin.trim()).filter(Boolean);
}

/**
 * Función validadora inyectada en NestJS ConfigModule.
 * Valida formatos estrictos de URLs y longitud mínima de claves criptográficas.
 */
export function validateEnvironment(input: Record<string, unknown>): Environment {
  const config = plainToInstance(Environment, input, { enableImplicitConversion: false });
  const errors = validateSync(config);

  if (errors.length > 0) {
    const invalidProps = errors.map((e) => e.property).join(', ');
    throw new Error(`Variables de entorno inválidas o faltantes: ${invalidProps}`);
  }

  if (config.JWT_SECRET.trim().length < 32) {
    throw new Error('JWT_SECRET debe contener al menos 32 caracteres criptográficos');
  }

  parseDurationToSeconds(config.JWT_EXPIRES_IN);

  let databaseUrl: URL;
  try {
    databaseUrl = new URL(config.DATABASE_URL);
  } catch {
    throw new Error('DATABASE_URL debe ser una URL válida');
  }

  if (!['postgres:', 'postgresql:'].includes(databaseUrl.protocol) || !databaseUrl.hostname) {
    throw new Error('DATABASE_URL debe apuntar a un host PostgreSQL válido');
  }

  for (const origin of parseOrigins(config.CORS_ORIGINS)) {
    let isValid: boolean;
    try {
      const url = new URL(origin);
      isValid = ['http:', 'https:'].includes(url.protocol) && url.origin === origin;
    } catch {
      isValid = false;
    }
    if (!isValid) {
      throw new Error(`CORS_ORIGINS contiene un origen HTTP(S) inválido: ${origin}`);
    }
  }

  return config;
}
