import { EventEmitter } from 'node:events';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { connect, type MqttClient } from 'mqtt';
import { validateEnvironment } from '../../src/config/environment';
import { MqttService } from '../../src/shared/infrastructure/mqtt/mqtt.service';

jest.mock('mqtt', () => ({ connect: jest.fn() }));

function createService(enabled: boolean): MqttService {
  return new MqttService(new ConfigService(validateEnvironment({
    DATABASE_URL: 'postgresql://user:password@localhost/netguard',
    MQTT_ENABLED: enabled,
  })));
}

describe('MQTT connection health', () => {
  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  it('does not create a client when MQTT is disabled', async () => {
    const service = createService(false);
    service.onModuleInit();
    expect(service.getConnectionStatus()).toBe('disabled');
    expect(connect).not.toHaveBeenCalled();
    await service.onModuleDestroy();
  });

  it('tracks initial connection, disconnection and recovery without publishing or subscribing', async () => {
    const errorLog = jest.spyOn(Logger.prototype, 'error');
    const client = Object.assign(new EventEmitter(), {
      connected: false,
      endAsync: jest.fn().mockResolvedValue(undefined),
      publish: jest.fn(),
      subscribe: jest.fn(),
    });
    jest.mocked(connect).mockReturnValue(client as unknown as MqttClient);
    const service = createService(true);

    expect(service.getConnectionStatus()).toBe('down');
    service.onModuleInit();
    expect(service.getConnectionStatus()).toBe('down');

    client.connected = true;
    client.emit('connect');
    expect(service.getConnectionStatus()).toBe('up');

    client.connected = false;
    client.emit('offline');
    client.emit('error', new Error('secret connection detail'));
    expect(service.getConnectionStatus()).toBe('down');
    expect(JSON.stringify(errorLog.mock.calls)).not.toContain('secret connection detail');

    client.connected = true;
    client.emit('connect');
    expect(service.getConnectionStatus()).toBe('up');
    expect(connect).toHaveBeenCalledTimes(1);
    expect(client.publish).not.toHaveBeenCalled();
    expect(client.subscribe).not.toHaveBeenCalled();

    await service.onModuleDestroy();
    expect(client.endAsync).toHaveBeenCalledWith(true);
  });
});
