import { createMqttOptions } from '../../src/shared/infrastructure/mqtt/mqtt.options';
import { Environment } from '../../src/config/environment';

describe('createMqttOptions (HU-004 / NE-42)', () => {
  let config: Environment;
  let mockReadPem: jest.Mock;

  beforeEach(() => {
    config = Object.assign(new Environment(), {
      MQTT_CLIENT_ID: 'test-client',
      MQTT_CA_PATH: 'certs/ca.crt',
      MQTT_CERT_PATH: 'certs/api.crt',
      MQTT_KEY_PATH: 'certs/api.key',
      MQTT_USERNAME: 'netguard-api',
      MQTT_PASSWORD: 'secret-password',
    });
    mockReadPem = jest.fn().mockReturnValue(Buffer.from('CERT_PEM_DATA'));
  });

  it('construye opciones TLS seguras con versión MQTT 5 y puerto seguro', () => {
    const options = createMqttOptions(config, mockReadPem);

    expect(options.protocolVersion).toBe(5);
    expect(options.protocol).toBe('mqtts');
    expect(options.rejectUnauthorized).toBe(true);
    expect(options.minVersion).toBe('TLSv1.2');
    expect(options.clientId).toBe('test-client');
    expect(options.username).toBe('netguard-api');
    expect(options.password).toBe('secret-password');
    expect(mockReadPem).toHaveBeenCalledWith('certs/ca.crt');
    expect(mockReadPem).toHaveBeenCalledWith('certs/api.crt');
    expect(mockReadPem).toHaveBeenCalledWith('certs/api.key');
  });

  it('lanza un error si no se puede leer un archivo de certificado configurado', () => {
    mockReadPem.mockImplementation(() => {
      throw new Error('ENOENT');
    });

    expect(() => createMqttOptions(config, mockReadPem)).toThrow(
      'No se pudo leer el archivo de certificado/clave MQTT',
    );
  });
});
