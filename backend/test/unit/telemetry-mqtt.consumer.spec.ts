
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Environment } from '../../src/config/environment';
import { TelemetryMqttConsumer } from '../../src/modules/test-cases/infrastructure/mqtt/telemetry-mqtt.consumer';
import type { ReceiveTelemetryUseCase } from '../../src/modules/test-cases/application/receive-telemetry.use-case';
import { InvalidTelemetryError } from '../../src/modules/test-cases/domain/telemetry-event';
import type { MessageSubscriberPort } from '../../src/shared/application/ports/message-subscriber.port';
import type { NodeActivityRepository } from '../../src/modules/nodes/application/ports/node-activity.repository';

describe('TelemetryMqttConsumer', () => {
  const topic = 'netguard/nodes/ESP32-01/telemetry';
  const payload = { nodeId: 'ESP32-01', executionId: 'explicit-id', details: { private: 'secret' } };
  let subscriber: jest.Mocked<MessageSubscriberPort>;
  let execute: jest.Mock;
  let findAll: jest.Mock;
  let consumer: TelemetryMqttConsumer;
  let warn: jest.SpyInstance;
  let errorLog: jest.SpyInstance;
  beforeEach(() => {
    jest.useFakeTimers();
    warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    errorLog = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    subscriber = { subscribe: jest.fn().mockResolvedValue(undefined), unsubscribe: jest.fn().mockResolvedValue(undefined) };
    execute = jest.fn().mockResolvedValue(undefined);
    findAll = jest.fn().mockResolvedValue([{ nodeId: 'ESP32-01' }]);
    consumer = new TelemetryMqttConsumer(subscriber, { execute } as unknown as ReceiveTelemetryUseCase,
      { findAll } as unknown as NodeActivityRepository,
      new ConfigService<Environment, true>({ MQTT_ENABLED: true }));
  });
  afterEach(async () => { await consumer.onModuleDestroy(); jest.restoreAllMocks(); jest.useRealTimers(); });

  it('delegates parsed payload to the use case on the exact telemetry topic', async () => {
    await consumer.onModuleInit();
    expect(subscriber.subscribe.mock.calls).toEqual([[topic, consumer.onMessage]]);
    await subscriber.subscribe.mock.calls[0]![1](topic, Buffer.from(JSON.stringify(payload)));
    expect(execute).toHaveBeenCalledWith(payload);
  });

  it.each(['{', 'null', '[]', '42', '"text"', '{}', '{"nodeId":"ESP32-02"}'])('discards malformed or inconsistent payload %s', async value => {
    await expect(consumer.onMessage(topic, Buffer.from(value))).resolves.toBeUndefined();
    expect(execute).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalled();
  });

  it.each(['netguard/nodes/ESP32-01/result', 'other/ESP32-01/telemetry', 'netguard/nodes/a/b/telemetry'])('rejects unexpected topic %s', async invalid => {
    await consumer.onMessage(invalid, Buffer.from(JSON.stringify(payload)));
    expect(execute).not.toHaveBeenCalled();
  });

  it('discards invalid UTF-8', async () => {
    await consumer.onMessage(topic, Buffer.from([0xff]));
    expect(execute).not.toHaveBeenCalled();
  });

  it.each([new InvalidTelemetryError('EXECUTION_NOT_FOUND'), new Error('private database secret')])('contains processing failure without exposing payloads or database errors', async error => {
    execute.mockRejectedValue(error);
    await expect(consumer.onMessage(topic, Buffer.from(JSON.stringify(payload)))).resolves.toBeUndefined();
    const logs = JSON.stringify([warn.mock.calls, errorLog.mock.calls]);
    expect(logs).not.toContain('secret');
    expect(logs).not.toContain('explicit-id');
    expect(logs).toContain(error instanceof InvalidTelemetryError ? 'EXECUTION_NOT_FOUND' : 'INTERNAL_ERROR');
  });

  it('retries unavailable startup and discovers later node registrations without duplicate subscriptions', async () => {
    subscriber.subscribe.mockRejectedValueOnce(new Error('offline'));
    await consumer.onModuleInit();
    await jest.advanceTimersByTimeAsync(1000);
    expect(subscriber.subscribe.mock.calls).toHaveLength(2);
    findAll.mockResolvedValue([{ nodeId: 'ESP32-01' }, { nodeId: 'ESP32-02' }]);
    await jest.advanceTimersByTimeAsync(1000);
    expect(subscriber.subscribe.mock.calls).toHaveLength(3);
    expect(subscriber.subscribe.mock.calls.at(-1)).toEqual(['netguard/nodes/ESP32-02/telemetry', consumer.onMessage]);
  });

  it('contains discovery failures and retries on the next tick', async () => {
    findAll.mockRejectedValueOnce(new Error('private database secret'));
    await consumer.onModuleInit();
    await jest.advanceTimersByTimeAsync(1000);
    expect(subscriber.subscribe.mock.calls).toEqual([[topic, consumer.onMessage]]);
    expect(errorLog).toHaveBeenCalledWith('Telemetry subscription discovery failed');
  });

  it('removes subscriptions and stops discovery/delivery during shutdown', async () => {
    await consumer.onModuleInit();
    await consumer.onModuleDestroy();
    await jest.advanceTimersByTimeAsync(3000);
    await consumer.onMessage(topic, Buffer.from(JSON.stringify(payload)));
    expect(findAll).toHaveBeenCalledTimes(1);
    expect(subscriber.unsubscribe.mock.calls).toEqual([[topic]]);
    expect(execute).not.toHaveBeenCalled();
  });

  it('does not query or subscribe when MQTT is disabled', async () => {
    const disabled = new TelemetryMqttConsumer(subscriber, { execute } as unknown as ReceiveTelemetryUseCase,
      { findAll } as unknown as NodeActivityRepository,
      new ConfigService<Environment, true>({ MQTT_ENABLED: false }));
    await disabled.onModuleInit();
    await disabled.refreshSubscriptions();
    expect(findAll).not.toHaveBeenCalled();
    expect(subscriber.subscribe.mock.calls).toHaveLength(0);
    await disabled.onModuleDestroy();
  });
});
