import { plainToInstance, Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, Max, Min, validateSync } from 'class-validator';

export class Environment {
  @IsIn(['development', 'test', 'production'])
  NODE_ENV = 'development';

  @IsString()
  @IsNotEmpty()
  HOST = '127.0.0.1';

  @Transform(({ value }: { value: unknown }) => typeof value === 'string' && value.trim() !== '' ? Number(value) : value)
  @IsInt()
  @Min(1)
  @Max(65535)
  PORT = 3000;

  @IsString()
  @IsNotEmpty()
  DATABASE_URL!: string;

  @Transform(({ value }: { value: unknown }) => typeof value === 'string' && value.trim() !== '' ? Number(value) : value)
  @IsInt()
  @Min(1)
  @Max(60000)
  DATABASE_TIMEOUT_MS = 5000;

  @Transform(({ value }: { value: unknown }) => typeof value === 'string' && value.trim() !== '' ? Number(value) : value)
  @IsInt()
  @Min(1000)
  @Max(86400000)
  NODE_HEARTBEAT_TIMEOUT_MS = 15000;

  @Transform(({ value }: { value: unknown }) => typeof value === 'string' && value.trim() !== '' ? Number(value) : value)
  @IsInt()
  @Min(500)
  @Max(86400000)
  NODE_HEARTBEAT_CHECK_INTERVAL_MS = 5000;

  @IsString()
  CORS_ORIGINS = 'http://localhost:4200';

  @Transform(({ value }: { value: unknown }) => value === 'true' ? true : value === 'false' ? false : value)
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
  JWT_EXPIRES_IN!: string;
}

export function parseDurationToSeconds(duration: string): number {
  const match = duration.trim().match(/^(\d+)([smhd]?)$/);
  if (!match || !match[1]) throw new Error('JWT_EXPIRES_IN must be a positive duration');
  const val = parseInt(match[1], 10);
  const unit = match[2];
  const multiplier = unit === 'd' ? 86400 : unit === 'h' ? 3600 : unit === 'm' ? 60 : 1;
  if (!Number.isSafeInteger(val * multiplier) || val <= 0 || val * multiplier > 2147483647) {
    throw new Error('JWT_EXPIRES_IN must be between 1 and 2147483647 seconds');
  }
  switch (unit) {
    case 's': return val;
    case 'm': return val * 60;
    case 'h': return val * 3600;
    case 'd': return val * 86400;
    default: return val;
  }
}

export function parseOrigins(value: string): string[] {
  return value.split(',').map((origin) => origin.trim()).filter(Boolean);
}

export function validateEnvironment(input: Record<string, unknown>): Environment {
  const config = plainToInstance(Environment, input, { enableImplicitConversion: false });
  const invalid = validateSync(config).map((error) => error.property);
  if (invalid.length > 0) {
    // Never include environment values: they may contain credentials.
    throw new Error('Invalid environment variables: ' + invalid.join(', '));
  }

  if (config.JWT_SECRET.trim().length < 32) {
    throw new Error('JWT_SECRET must contain at least 32 characters');
  }
  parseDurationToSeconds(config.JWT_EXPIRES_IN);

  let database: URL;
  try {
    database = new URL(config.DATABASE_URL);
  } catch {
    throw new Error('DATABASE_URL must be a PostgreSQL connection URL');
  }
  if (!['postgres:', 'postgresql:'].includes(database.protocol) || !database.hostname || database.pathname.length < 2) {
    throw new Error('DATABASE_URL must identify a PostgreSQL host and database');
  }

  for (const origin of parseOrigins(config.CORS_ORIGINS)) {
    let url: URL;
    try {
      url = new URL(origin);
    } catch {
      throw new Error('CORS_ORIGINS must contain exact HTTP(S) origins');
    }
    if (!['http:', 'https:'].includes(url.protocol) || url.origin !== origin) {
      throw new Error('CORS_ORIGINS must contain exact HTTP(S) origins without paths or credentials');
    }
  }

  if (config.MQTT_ENABLED) {
    let broker: URL;
    try {
      broker = new URL(config.MQTT_URL);
    } catch {
      throw new Error('MQTT_URL must be an mqtts:// URL');
    }
    if (broker.protocol !== 'mqtts:' || !broker.hostname || broker.username || broker.password ||
        (broker.pathname !== '' && broker.pathname !== '/') || broker.search || broker.hash) {
      throw new Error('MQTT_URL must be mqtts://host:port; use separate credential variables');
    }
    if (Boolean(config.MQTT_CERT_PATH) !== Boolean(config.MQTT_KEY_PATH)) {
      throw new Error('MQTT_CERT_PATH and MQTT_KEY_PATH must be provided together');
    }
    if (Boolean(config.MQTT_USERNAME) !== Boolean(config.MQTT_PASSWORD)) {
      throw new Error('MQTT_USERNAME and MQTT_PASSWORD must be provided together');
    }
    if (!config.MQTT_CA_PATH?.trim() || !config.MQTT_CERT_PATH?.trim() || !config.MQTT_KEY_PATH?.trim()) {
      throw new Error('MQTT_CA_PATH, MQTT_CERT_PATH and MQTT_KEY_PATH are required for local mTLS');
    }
    if (!config.MQTT_USERNAME?.trim() || !config.MQTT_PASSWORD?.trim()) {
      throw new Error('MQTT_USERNAME and MQTT_PASSWORD are required for local authentication');
    }
  }

  return config;
}
