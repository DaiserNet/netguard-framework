import { validateEnvironment } from '../../src/config/environment';
import { createMqttOptions } from '../../src/shared/infrastructure/mqtt/mqtt.options';

describe('MQTT TLS options', () => {
  const base = {
    JWT_SECRET: 'unit-test-only-secret-with-32-characters', JWT_EXPIRES_IN: '3600s',
  DATABASE_URL: 'postgresql://user:pass@localhost/db', MQTT_ENABLED: 'true',
    MQTT_CA_PATH: 'ca.crt', MQTT_CERT_PATH: 'api.crt', MQTT_KEY_PATH: 'api.key',
    MQTT_USERNAME: 'netguard-api', MQTT_PASSWORD: 'unit-test-password',
  };

  it('loads mTLS material, authenticates locally, and verifies the broker using MQTT 5', () => {
    const readPem = jest.fn((path: string) => Buffer.from(path));
    const options = createMqttOptions(validateEnvironment(base), readPem);
    expect(options).toMatchObject({
      protocol: 'mqtts', protocolVersion: 5, rejectUnauthorized: true, minVersion: 'TLSv1.2',
      ca: Buffer.from('ca.crt'), cert: Buffer.from('api.crt'), key: Buffer.from('api.key'),
      clientId: 'netguard-api-local', username: base.MQTT_USERNAME, password: base.MQTT_PASSWORD,
      clean: true, connectTimeout: 10000, reconnectPeriod: 5000,
      reconnectOnConnackError: true, resubscribe: false, queueQoSZero: false,
    });
    expect(readPem.mock.calls).toEqual([['ca.crt'], ['api.crt'], ['api.key']]);
  });

  it.each(['ca.crt', 'api.crt', 'api.key'])('fails safely when the TLS file %s cannot be read', (failedPath) => {
    const readPem = (path: string): Buffer => {
      if (path === failedPath) throw new Error('secret-path-and-key');
      return Buffer.from(path);
    };
    expect(() => createMqttOptions(validateEnvironment(base), readPem))
      .toThrow('Cannot read a configured MQTT TLS certificate/key file');
  });
});
