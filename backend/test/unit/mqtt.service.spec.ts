import { ConfigService } from '@nestjs/config';
import { EventEmitter } from 'node:events';
import * as mqtt from 'mqtt';
import { MqttService } from '../../src/shared/infrastructure/mqtt/mqtt.service';
import { Environment } from '../../src/config/environment';

jest.mock('mqtt');
jest.mock('../../src/shared/infrastructure/mqtt/mqtt.options', () => ({
  createMqttOptions: jest.fn().mockReturnValue({}),
}));

class MockMqttClient extends EventEmitter {
  connected = false;
  options = { reconnectPeriod: 5000 };
  publishAsync = jest.fn().mockResolvedValue(undefined);
  subscribeAsync = jest.fn().mockImplementation((topic: string, opts: { qos: number }) =>
    Promise.resolve([{ topic, qos: opts.qos }]),
  );
  unsubscribeAsync = jest.fn().mockResolvedValue({ cmd: 'unsuback', granted: [0] });
  endAsync = jest.fn().mockResolvedValue(undefined);
  stream = { destroy: jest.fn() };
}

describe('MqttService (HU-004 / NE-42)', () => {
  let service: MqttService;
  let mockClient: MockMqttClient;
  let configService: ConfigService<Environment, true>;

  beforeEach(() => {
    mockClient = new MockMqttClient();
    (mqtt.connect as jest.Mock).mockReturnValue(mockClient);

    const envMap: Record<string, unknown> = {
      MQTT_ENABLED: true,
      MQTT_URL: 'mqtts://localhost:8883',
      MQTT_CLIENT_ID: 'test-api',
      MQTT_CA_PATH: 'certs/ca.crt',
      MQTT_CERT_PATH: 'certs/api.crt',
      MQTT_KEY_PATH: 'certs/api.key',
      MQTT_USERNAME: 'netguard-api',
      MQTT_PASSWORD: 'test-password',
    };

    configService = {
      get: jest.fn((key: string) => envMap[key]),
    } as unknown as ConfigService<Environment, true>;

    service = new MqttService(configService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('reporta status disabled si MQTT_ENABLED está en false', () => {
    (configService.get as jest.Mock).mockImplementation((key: string) =>
      key === 'MQTT_ENABLED' ? false : undefined,
    );
    service.onModuleInit();
    expect(service.getConnectionStatus()).toBe('disabled');
  });

  it('conecta y reporta status up al recibir evento connect', () => {
    service.onModuleInit();
    mockClient.connected = true;
    mockClient.emit('connect');

    expect(service.getConnectionStatus()).toBe('up');
  });

  it('permite publicar mensajes con QoS 1 en tópicos válidos', async () => {
    service.onModuleInit();
    mockClient.connected = true;

    await service.publish('netguard/nodes/esp32-01/command', '{"test":1}');

    expect(mockClient.publishAsync).toHaveBeenCalledWith(
      'netguard/nodes/esp32-01/command',
      '{"test":1}',
      { qos: 1, retain: false },
    );
  });

  it('rechaza suscripciones si el tópico contiene comodines no autorizados o caracteres inválidos', async () => {
    service.onModuleInit();
    mockClient.connected = true;

    await expect(service.subscribe('netguard/nodes/+/command', jest.fn())).rejects.toThrow(
      'INVALID_TOPIC',
    );
  });

  it('despacha mensajes recibidos hacia el manejador suscrito', async () => {
    service.onModuleInit();
    mockClient.connected = true;

    const handler = jest.fn();
    await service.subscribe('netguard/nodes/esp32-01/telemetry', handler);

    const payload = Buffer.from('{"status":"OK"}');
    mockClient.emit('message', 'netguard/nodes/esp32-01/telemetry', payload);

    // Espera microtask
    await new Promise((r) => setImmediate(r));

    expect(handler).toHaveBeenCalledWith(
      'netguard/nodes/esp32-01/telemetry',
      new Uint8Array(payload),
    );
  });

  it('publica órdenes operativas mediante publishCommand en netguard/nodes/{nodeId}/command con QoS 1 y retain: false (BE-04)', async () => {
    service.onModuleInit();
    mockClient.connected = true;

    await service.publishCommand('opi-edge-01', { command: 'RUN_AUDIT', vector: 'DNS_CHECK' });

    expect(mockClient.publishAsync).toHaveBeenCalledWith(
      'netguard/nodes/opi-edge-01/command',
      JSON.stringify({ command: 'RUN_AUDIT', vector: 'DNS_CHECK' }),
      { qos: 1, retain: false },
    );
  });
});
