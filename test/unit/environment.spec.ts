import { parseOrigins, validateEnvironment } from '../../src/config/environment';

const base = { DATABASE_URL: 'postgresql://user:password@localhost:5432/netguard' };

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

  it('requires the database URL', () => {
    expect(() => validateEnvironment({})).toThrow('DATABASE_URL');
  });

  it.each(['mysql://host/db', 'postgresql://host', 'invalid-secret'])('rejects invalid database URL without leaking it', (DATABASE_URL) => {
    expect(() => validateEnvironment({ DATABASE_URL })).toThrow('DATABASE_URL');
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
    expect(validateEnvironment({ ...base, MQTT_ENABLED: 'true', MQTT_CERT_PATH: 'api.crt', MQTT_KEY_PATH: 'api.key' }).MQTT_ENABLED).toBe(true);
  });

  it.each(['*', 'http://localhost:4200/path', 'http://user:pass@localhost:4200', 'null'])('rejects a non-exact origin %p', (CORS_ORIGINS) => {
    expect(() => validateEnvironment({ ...base, CORS_ORIGINS })).toThrow('CORS_ORIGINS');
  });

  it('parses the shared HTTP/WebSocket origin allowlist', () => {
    const config = validateEnvironment({ ...base, CORS_ORIGINS: 'http://localhost:4200, https://example.com' });
    expect(parseOrigins(config.CORS_ORIGINS)).toEqual(['http://localhost:4200', 'https://example.com']);
  });
});
