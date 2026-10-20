import { parseDurationToSeconds, parseOrigins, validateEnvironment } from '../../src/config/environment';

const base = { JWT_SECRET: 'unit-test-only-secret-with-32-characters', JWT_EXPIRES_IN: '3600s', DATABASE_URL: 'postgresql://user:password@localhost:5432/netguard' };
const mqtt = { MQTT_CA_PATH: 'ca.crt', MQTT_CERT_PATH: 'api.crt', MQTT_KEY_PATH: 'api.key', MQTT_USERNAME: 'netguard-api', MQTT_PASSWORD: 'unit-test-password' };

describe('Environment validation', () => {
  it('converts explicit false correctly and applies defaults', () => {
    const config = validateEnvironment({ ...base, PORT: '3100', MQTT_ENABLED: 'false' });
    expect(config.PORT).toBe(3100);
    expect(config.MQTT_ENABLED).toBe(false);
    expect(config.HOST).toBe('127.0.0.1');
  });

  it.each(['', 'abc', '0', '65536', '3.5'])('rejects invalid PORT %p', (PORT) => {
    expect(() => validateEnvironment({ ...base, PORT })).toThrow('PORT');
  });

  it.each(['yes', '1', ''])('rejects ambiguous boolean %p', (MQTT_ENABLED) => {
    expect(() => validateEnvironment({ ...base, MQTT_ENABLED })).toThrow('MQTT_ENABLED');
  });

  it('sets a bounded database timeout and converts an explicit value', () => {
    expect(validateEnvironment(base).DATABASE_TIMEOUT_MS).toBe(5000);
    expect(validateEnvironment({ ...base, DATABASE_TIMEOUT_MS: '2000' }).DATABASE_TIMEOUT_MS).toBe(2000);
  });

  it.each(['', 'invalid', '0', '-1', '1.5', '60001'])('rejects an invalid database timeout %p', (DATABASE_TIMEOUT_MS) => {
    expect(() => validateEnvironment({ ...base, DATABASE_TIMEOUT_MS })).toThrow('DATABASE_TIMEOUT_MS');
  });

  it('sets bounded node heartbeat timeout and interval with defaults and explicit conversion', () => {
    const defaults = validateEnvironment(base);
    expect(defaults.NODE_HEARTBEAT_TIMEOUT_MS).toBe(15000);
    expect(defaults.NODE_HEARTBEAT_CHECK_INTERVAL_MS).toBe(5000);

    const explicit = validateEnvironment({
      ...base,
      NODE_HEARTBEAT_TIMEOUT_MS: '30000',
      NODE_HEARTBEAT_CHECK_INTERVAL_MS: '10000',
    });
    expect(explicit.NODE_HEARTBEAT_TIMEOUT_MS).toBe(30000);
    expect(explicit.NODE_HEARTBEAT_CHECK_INTERVAL_MS).toBe(10000);
  });

  it.each(['', 'invalid', '0', '999', '-100', '86400001'])('rejects invalid NODE_HEARTBEAT_TIMEOUT_MS %p', (NODE_HEARTBEAT_TIMEOUT_MS) => {
    expect(() => validateEnvironment({ ...base, NODE_HEARTBEAT_TIMEOUT_MS })).toThrow('NODE_HEARTBEAT_TIMEOUT_MS');
  });

  it.each(['', 'invalid', '0', '499', '-50', '86400001'])('rejects invalid NODE_HEARTBEAT_CHECK_INTERVAL_MS %p', (NODE_HEARTBEAT_CHECK_INTERVAL_MS) => {
    expect(() => validateEnvironment({ ...base, NODE_HEARTBEAT_CHECK_INTERVAL_MS })).toThrow('NODE_HEARTBEAT_CHECK_INTERVAL_MS');
  });

  it('requires the database URL', () => {
    expect(() => validateEnvironment({})).toThrow('DATABASE_URL');
  });

  it.each(['mysql://host/db', 'postgresql://host', 'invalid-secret'])('rejects invalid database URL without leaking it', (DATABASE_URL) => {
    expect(() => validateEnvironment({ ...base, DATABASE_URL })).toThrow('DATABASE_URL');
    try {
      validateEnvironment({ DATABASE_URL });
    } catch (error) {
      expect((error as Error).message).not.toContain(DATABASE_URL);
    }
  });

  it.each(['mqtt://localhost:1883', 'mqtts://user:password@localhost', 'mqtts://localhost/topic'])('requires a TLS broker URL without embedded credentials/path: %p', (MQTT_URL) => {
    expect(() => validateEnvironment({ ...base, MQTT_ENABLED: 'true', MQTT_URL })).toThrow('MQTT_URL');
  });

  it('requires both mTLS certificate and private key', () => {
    expect(() => validateEnvironment({ ...base, MQTT_ENABLED: 'true', MQTT_CERT_PATH: 'api.crt' })).toThrow('MQTT_KEY_PATH');
  });

  it('requires username and password together', () => {
    expect(() => validateEnvironment({ ...base, MQTT_ENABLED: 'true', MQTT_USERNAME: 'api' })).toThrow('MQTT_PASSWORD');
  });

  it('accepts TLS with a certificate/key pair', () => {
    expect(validateEnvironment({ ...base, ...mqtt, MQTT_ENABLED: 'true' }).MQTT_ENABLED).toBe(true);
  });

  it.each(['*', 'http://localhost:4200/path', 'http://user:pass@localhost:4200', 'null'])('rejects a non-exact origin %p', (CORS_ORIGINS) => {
    expect(() => validateEnvironment({ ...base, CORS_ORIGINS })).toThrow('CORS_ORIGINS');
  });

  it('parses the shared HTTP/WebSocket origin allowlist', () => {
    const config = validateEnvironment({ ...base, CORS_ORIGINS: 'http://localhost:4200, https://example.com' });
    expect(parseOrigins(config.CORS_ORIGINS)).toEqual(['http://localhost:4200', 'https://example.com']);
  });
});

describe('HU-004 required local authentication', () => {
  it.each(['MQTT_CA_PATH', 'MQTT_CERT_PATH', 'MQTT_KEY_PATH', 'MQTT_USERNAME', 'MQTT_PASSWORD'])('rejects missing or blank %s only when MQTT is enabled', (field) => {
      for (const value of [undefined, '', '   ']) {
        expect(() => validateEnvironment({ ...base, ...mqtt, MQTT_ENABLED: true, [field]: value })).toThrow(field);
        expect(() => validateEnvironment({ ...base, ...mqtt, MQTT_ENABLED: false, [field]: value })).not.toThrow();
      }
    });

  it('does not include credentials in validation errors', () => {
    try {
      validateEnvironment({ ...base, ...mqtt, MQTT_ENABLED: true, MQTT_PASSWORD: { secret: 'never-log-this' } });
      throw new Error('Expected validation to reject credentials');
    } catch (error) {
      expect((error as Error).message).toContain('MQTT_PASSWORD');
      expect((error as Error).message).not.toContain('never-log-this');
    }
  });
});

describe('HU-018 JWT configuration', () => {
  it('uses explicit JWT_SECRET and JWT_EXPIRES_IN', () => {
    const config = validateEnvironment(base);
    expect(config.JWT_SECRET).toBeDefined();
    expect(config.JWT_SECRET.length).toBeGreaterThanOrEqual(16);
    expect(config.JWT_EXPIRES_IN).toBe('3600s');
  });

  it('rejects empty or whitespace JWT_SECRET', () => {
    expect(() => validateEnvironment({ ...base, JWT_SECRET: '' })).toThrow('JWT_SECRET');
  });

  it('parses duration formats to seconds correctly', () => {
    expect(parseDurationToSeconds('3600')).toBe(3600);
    expect(parseDurationToSeconds('60s')).toBe(60);
    expect(parseDurationToSeconds('15m')).toBe(900);
    expect(parseDurationToSeconds('2h')).toBe(7200);
    expect(parseDurationToSeconds('1d')).toBe(86400);
    expect(() => parseDurationToSeconds('invalid')).toThrow('JWT_EXPIRES_IN');
  });
});

describe('HU-018 fail-closed configuration', () => {
  it.each([undefined, '', '   ', 'short'])('rejects missing or weak secret %p', JWT_SECRET => {
    expect(() => validateEnvironment({ ...base, JWT_SECRET })).toThrow('JWT_SECRET');
  });
  it.each([undefined, '', '0', '-1', 'abc', '1.5h', '999999999999999999999d'])('rejects invalid expiration %p', JWT_EXPIRES_IN => {
    expect(() => validateEnvironment({ ...base, JWT_EXPIRES_IN })).toThrow('JWT_EXPIRES_IN');
  });
});
