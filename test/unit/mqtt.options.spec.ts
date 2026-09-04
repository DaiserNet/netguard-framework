import { validateEnvironment } from '../../src/config/environment';
import { createMqttOptions } from '../../src/shared/infrastructure/mqtt/mqtt.options';

describe('MQTT TLS options', () => {
  const base = { DATABASE_URL: 'postgresql://user:pass@localhost/db', MQTT_ENABLED: 'true' };

  it('loads mTLS material, uses MQTT 5 and verifies the broker certificate', () => {
    const config = validateEnvironment({ ...base, MQTT_CA_PATH: 'ca.crt', MQTT_CERT_PATH: 'api.crt', MQTT_KEY_PATH: 'api.key' });
    const readPem = jest.fn((path: string) => Buffer.from(path));
    const options = createMqttOptions(config, readPem);
    expect(options).toMatchObject({
      protocolVersion: 5, rejectUnauthorized: true, minVersion: 'TLSv1.2',
      ca: Buffer.from('ca.crt'), cert: Buffer.from('api.crt'), key: Buffer.from('api.key'),
      queueQoSZero: false,
    });
    expect(readPem).toHaveBeenCalledTimes(3);
  });

  it('uses platform CAs when no private CA is configured', () => {
    const readPem = jest.fn();
    expect(createMqttOptions(validateEnvironment(base), readPem).ca).toBeUndefined();
    expect(readPem).not.toHaveBeenCalled();
  });

  it('fails instead of ignoring unreadable certificates', () => {
    const config = validateEnvironment({ ...base, MQTT_CA_PATH: 'missing.crt' });
    expect(() => createMqttOptions(config, () => { throw new Error('secret-path'); })).toThrow('Cannot read');
  });
});
