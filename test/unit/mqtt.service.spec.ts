import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { inspect } from 'node:util';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { connect, type ISubscriptionGrant, type MqttClient } from 'mqtt';
import { validateEnvironment } from '../../src/config/environment';
import type { MessageHandler } from '../../src/shared/application/ports/message-subscriber.port';
import { MessageTransportError, type MessageTransportErrorCode } from '../../src/shared/application/ports/message-transport.error';
import { MqttService } from '../../src/shared/infrastructure/mqtt/mqtt.service';

jest.mock('mqtt', () => ({ connect: jest.fn() }));
jest.mock('node:fs', () => ({
  ...jest.requireActual<typeof import('node:fs')>('node:fs'),
  readFileSync: jest.fn(),
}));

const settings = {
  JWT_SECRET: 'unit-test-only-secret-with-32-characters', JWT_EXPIRES_IN: '3600s',
  DATABASE_URL: 'postgresql://test-user:database-secret@localhost/netguard',
  MQTT_ENABLED: true,
  MQTT_URL: 'mqtts://unit-broker.invalid:8883',
  MQTT_CLIENT_ID: 'hu004-unit-client',
  MQTT_CA_PATH: 'private-fixtures/ca.pem',
  MQTT_CERT_PATH: 'private-fixtures/client.pem',
  MQTT_KEY_PATH: 'private-fixtures/client.key',
  MQTT_USERNAME: 'private-mqtt-username',
  MQTT_PASSWORD: 'private-mqtt-password',
};
const pemFiles = new Map([
  [settings.MQTT_CA_PATH, Buffer.from('private-ca-material')],
  [settings.MQTT_CERT_PATH, Buffer.from('private-cert-material')],
  [settings.MQTT_KEY_PATH, Buffer.from('private-key-material')],
]);
const topic = 'nodes/private-node/commands';
const otherTopic = 'nodes/private-node/results';
const payload = 'private-command-payload';
const secrets = [
  ...Object.values(settings).filter((value): value is string => typeof value === 'string'),
  ...[...pemFiles.values()].map((value) => value.toString()),
  topic, otherTopic, payload, 'private-library-error',
];
const sensitiveError = (): Error => new Error(secrets.join(' | '));

class MockMqttClient extends EventEmitter {
  connected = false;
  options = { reconnectPeriod: 5000 };
  stream = { destroy: jest.fn<void, []>() };
  publish = jest.fn();
  subscribe = jest.fn();
  publishAsync = jest.fn<ReturnType<MqttClient['publishAsync']>, Parameters<MqttClient['publishAsync']>>()
    .mockResolvedValue(undefined);
  subscribeAsync = jest.fn<ReturnType<MqttClient['subscribeAsync']>, Parameters<MqttClient['subscribeAsync']>>()
    .mockImplementation((requestedTopic) => {
      if (typeof requestedTopic !== 'string') throw new Error('Expected an exact topic');
      return Promise.resolve([{ topic: requestedTopic, qos: 1 }]);
    });
  unsubscribeAsync = jest.fn<ReturnType<MqttClient['unsubscribeAsync']>, Parameters<MqttClient['unsubscribeAsync']>>()
    .mockResolvedValue(undefined);
  endAsync = jest.fn<ReturnType<MqttClient['endAsync']>, Parameters<MqttClient['endAsync']>>()
    .mockResolvedValue(undefined);

  goOnline(): void {
    this.connected = true;
    this.emit('connect');
  }

  goOffline(): void {
    this.connected = false;
    this.emit('offline');
    this.emit('close');
  }
}

function createService(enabled = true): MqttService {
  return new MqttService(new ConfigService(validateEnvironment({ ...settings, MQTT_ENABLED: enabled })));
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function silenceLogger() {
  return {
    log: jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined),
    warn: jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined),
    error: jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined),
  };
}

function expectSanitized(error: unknown, code: MessageTransportErrorCode): void {
  expect(error).toBeInstanceOf(MessageTransportError);
  expect(error).toMatchObject({ name: 'MessageTransportError', code, message: 'Message transport: ' + code });
  expect(error).not.toHaveProperty('cause');
  for (const secret of secrets) expect(inspect(error, { depth: null })).not.toContain(secret);
}

// Attach rejection handling before driving disconnects, acknowledgements or timers.
function resultOf(operation: Promise<unknown>): Promise<unknown> {
  return operation.catch((error: unknown) => error);
}

// Message delivery and its rejection isolation each use a promise continuation.
async function flushMessages(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe('MqttService (HU004)', () => {
  let client: MockMqttClient;
  let service: MqttService;
  let logs: ReturnType<typeof silenceLogger>;
  let fakeTimers: boolean;

  beforeEach(() => {
    fakeTimers = false;
    logs = silenceLogger();
    client = new MockMqttClient();
    // The only structural cast is at the MQTT library boundary.
    jest.mocked(connect).mockReset().mockReturnValue(client as unknown as MqttClient);
    jest.mocked(readFileSync).mockReset().mockImplementation((path) => {
      const material = typeof path === 'string' ? pemFiles.get(path) : undefined;
      if (!material) throw new Error('Unexpected TLS file read');
      return material;
    });
    service = createService();
  });

  afterEach(async () => {
    try {
      const shutdown = service.onModuleDestroy();
      if (fakeTimers) await jest.runAllTimersAsync();
      await shutdown;
      // Inspect Error objects too: JSON.stringify would hide their messages.
      const output = inspect(Object.values(logs).flatMap((spy) => spy.mock.calls), { depth: null });
      for (const secret of secrets) expect(output).not.toContain(secret);
    } finally {
      jest.useRealTimers();
    }
  });

  function startConnected(): void {
    service.onModuleInit();
    client.goOnline();
  }

  function useFakeTimers(): void {
    jest.useFakeTimers();
    fakeTimers = true;
  }

  describe('connection health and initialization', () => {
    it('does not create a client or read TLS files when MQTT is disabled', async () => {
      service = createService(false);
      service.onModuleInit();
      expect(service.getConnectionStatus()).toBe('disabled');
      expect(connect).not.toHaveBeenCalled();
      expect(readFileSync).not.toHaveBeenCalled();
      await service.onModuleDestroy();
      expect(service.getConnectionStatus()).toBe('disabled');
      expect(client.endAsync).not.toHaveBeenCalled();
    });

    it('tracks initial connection, disconnection and recovery without publishing or subscribing', async () => {
      expect(service.getConnectionStatus()).toBe('down');
      service.onModuleInit();
      expect(service.getConnectionStatus()).toBe('down');
      client.goOnline();
      expect(service.getConnectionStatus()).toBe('up');

      client.goOffline();
      client.emit('error', sensitiveError());
      client.emit('reconnect');
      expect(service.getConnectionStatus()).toBe('down');
      expect(logs.error).toHaveBeenCalledWith('MQTT connection failed; check broker, TLS and credentials');

      client.goOnline();
      expect(service.getConnectionStatus()).toBe('up');
      expect(connect).toHaveBeenCalledTimes(1);
      expect(client.publish).not.toHaveBeenCalled();
      expect(client.subscribe).not.toHaveBeenCalled();
      expect(client.publishAsync).not.toHaveBeenCalled();
      expect(client.subscribeAsync).not.toHaveBeenCalled();

      await service.onModuleDestroy();
      expect(service.getConnectionStatus()).toBe('down');
      expect(client.endAsync).toHaveBeenCalledWith(false);
    });

    it('passes the actual MQTT 5, verified TLS and authentication options to connect', () => {
      service.onModuleInit();
      expect(connect).toHaveBeenCalledTimes(1);
      expect(connect).toHaveBeenCalledWith(settings.MQTT_URL, {
        protocolVersion: 5,
        protocol: 'mqtts',
        clientId: settings.MQTT_CLIENT_ID,
        clean: true,
        connectTimeout: 10000,
        reconnectPeriod: 5000,
        reconnectOnConnackError: true,
        resubscribe: false,
        queueQoSZero: false,
        rejectUnauthorized: true,
        minVersion: 'TLSv1.2',
        ca: pemFiles.get(settings.MQTT_CA_PATH),
        cert: pemFiles.get(settings.MQTT_CERT_PATH),
        key: pemFiles.get(settings.MQTT_KEY_PATH),
        username: settings.MQTT_USERNAME,
        password: settings.MQTT_PASSWORD,
      });
      expect(jest.mocked(readFileSync).mock.calls).toEqual([
        [settings.MQTT_CA_PATH], [settings.MQTT_CERT_PATH], [settings.MQTT_KEY_PATH],
      ]);
    });

    it('keeps one client and one listener per event across repeated initialization and reconnects', () => {
      service.onModuleInit();
      for (let attempt = 0; attempt < 3; attempt++) {
        client.goOnline();
        service.onModuleInit();
        client.goOffline();
        client.emit('reconnect');
        service.onModuleInit();
      }
      expect(connect).toHaveBeenCalledTimes(1);
      expect(readFileSync).toHaveBeenCalledTimes(3);
      for (const event of ['connect', 'reconnect', 'error', 'offline', 'close', 'message']) {
        expect(client.listenerCount(event)).toBe(1);
      }
      expect(client.publishAsync).not.toHaveBeenCalled();
      expect(client.subscribeAsync).not.toHaveBeenCalled();
    });

    it.each(['TLS read', 'connect'] as const)('sanitizes a synchronous %s failure and permits a later initialization', (failure) => {
      if (failure === 'TLS read') jest.mocked(readFileSync).mockImplementationOnce(() => { throw sensitiveError(); });
      else jest.mocked(connect).mockImplementationOnce(() => { throw sensitiveError(); });

      expect(() => service.onModuleInit()).toThrow(new Error('Cannot initialize MQTT; check configuration and TLS files'));
      expect(service.getConnectionStatus()).toBe('down');
      if (failure === 'TLS read') expect(connect).not.toHaveBeenCalled();
      expect(client.eventNames()).toEqual([]);

      startConnected();
      expect(service.getConnectionStatus()).toBe('up');
      expect(client.listenerCount('message')).toBe(1);
    });

    it('does not initialize after destruction before startup', async () => {
      await service.onModuleDestroy();
      service.onModuleInit();
      expect(connect).not.toHaveBeenCalled();
      expect(readFileSync).not.toHaveBeenCalled();
      expect(service.getConnectionStatus()).toBe('down');
    });
  });

  describe('publishing', () => {
    it('delegates strings with QoS 1 and retain false, waiting for the broker acknowledgement', async () => {
      startConnected();
      const ack = deferred<Awaited<ReturnType<MqttClient['publishAsync']>>>();
      client.publishAsync.mockReturnValueOnce(ack.promise);
      const settled = jest.fn();
      const publishing = service.publish(topic, payload).then(settled);
      expect(client.publishAsync).toHaveBeenCalledTimes(1);
      expect(client.publishAsync).toHaveBeenCalledWith(topic, payload, { qos: 1, retain: false });
      await flushMessages();
      expect(settled).not.toHaveBeenCalled();

      ack.resolve({ cmd: 'puback', messageId: 42 });
      await publishing;
      expect(settled).toHaveBeenCalledWith(undefined);
    });

    it('copies only the supplied byte view into a Buffer without corrupting binary bytes', async () => {
      startConnected();
      const backing = new Uint8Array([9, 0, 128, 255, 8]);
      const bytes = backing.subarray(1, 4);
      await expect(service.publish(topic, bytes)).resolves.toBeUndefined();
      const sent = client.publishAsync.mock.calls[0]?.[1];
      expect(Buffer.isBuffer(sent)).toBe(true);
      expect(sent).toEqual(Buffer.from([0, 128, 255]));
      expect(client.publishAsync).toHaveBeenCalledWith(topic, sent, { qos: 1, retain: false });
      backing.fill(7);
      expect(sent).toEqual(Buffer.from([0, 128, 255]));
    });

    it.each(['disabled', 'before startup', 'connecting', 'disconnected'] as const)('rejects publish and subscribe while %s without queuing broker calls', async (state) => {
      if (state === 'disabled') service = createService(false);
      if (state !== 'before startup') service.onModuleInit();
      if (state === 'disconnected') {
        client.goOnline();
        client.goOffline();
      }
      expectSanitized(await resultOf(service.publish(topic, payload)), 'NOT_CONNECTED');
      expectSanitized(await resultOf(service.subscribe(topic, jest.fn())), 'NOT_CONNECTED');
      expect(client.publishAsync).not.toHaveBeenCalled();
      expect(client.subscribeAsync).not.toHaveBeenCalled();
    });
  });

  describe('exact topic validation', () => {
    it.each([
      ['empty', ''],
      ['single-level wildcard', 'nodes/+/commands'],
      ['multi-level wildcard', 'nodes/#'],
      ['NUL', 'nodes/\u0000/commands'],
      ['too many UTF-8 bytes', 'é'.repeat(32768)],
      ['unpaired surrogate', 'nodes/\ud800/commands'],
    ])('rejects %s for every port operation before touching the broker', async (_label, invalidTopic) => {
      startConnected();
      expectSanitized(await resultOf(service.publish(invalidTopic, payload)), 'INVALID_TOPIC');
      expectSanitized(await resultOf(service.subscribe(invalidTopic, jest.fn())), 'INVALID_TOPIC');
      expectSanitized(await resultOf(service.unsubscribe(invalidTopic)), 'INVALID_TOPIC');
      expect(client.publishAsync).not.toHaveBeenCalled();
      expect(client.subscribeAsync).not.toHaveBeenCalled();
      expect(client.unsubscribeAsync).not.toHaveBeenCalled();
    });

    it('accepts the MQTT UTF-8 byte limit including a well-formed surrogate pair', async () => {
      startConnected();
      const validTopic = 'é'.repeat(32765) + '😀a';
      expect(Buffer.byteLength(validTopic)).toBe(65535);
      await service.publish(validTopic, payload);
      await service.subscribe(validTopic, jest.fn());
      await service.unsubscribe(validTopic);
      expect(client.publishAsync).toHaveBeenCalledWith(validTopic, payload, { qos: 1, retain: false });
      expect(client.subscribeAsync).toHaveBeenCalledWith(validTopic, { qos: 1 });
      expect(client.unsubscribeAsync).toHaveBeenCalledWith(validTopic);
    });
  });

  describe('subscriptions and delivery', () => {
    it('registers before SUBACK so immediate retained delivery is received, but waits for QoS 1 approval', async () => {
      startConnected();
      const ack = deferred<ISubscriptionGrant[]>();
      const handler = jest.fn<void, Parameters<MessageHandler>>();
      const settled = jest.fn();
      client.subscribeAsync.mockImplementationOnce((requestedTopic) => {
        client.emit('message', requestedTopic, Buffer.from(payload), { retain: true });
        return ack.promise;
      });
      const subscribing = service.subscribe(topic, handler).then(settled);
      await flushMessages();
      expect(client.subscribeAsync).toHaveBeenCalledTimes(1);
      expect(client.subscribeAsync).toHaveBeenCalledWith(topic, { qos: 1 });
      expect(handler).toHaveBeenCalledWith(topic, new Uint8Array(Buffer.from(payload)));
      expect(settled).not.toHaveBeenCalled();
      ack.resolve([{ topic, qos: 1 }]);
      await subscribing;
      expect(settled).toHaveBeenCalledWith(undefined);
    });

    it('delivers only exact subscribed topics and passes copied bytes without MQTT packet details', async () => {
      startConnected();
      const handler = jest.fn<void, Parameters<MessageHandler>>();
      await service.subscribe(topic, handler);
      const bytes = Buffer.from([0, 128, 255]);
      client.emit('message', topic + '/child', bytes);
      client.emit('message', otherTopic, bytes);
      client.emit('message', topic, bytes, { qos: 1, retain: true, properties: { userProperties: { secret: payload } } });
      await flushMessages();
      expect(handler).toHaveBeenCalledTimes(1);
      expect(handler).toHaveBeenCalledWith(topic, new Uint8Array([0, 128, 255]));
      const delivered = handler.mock.calls[0]?.[1];
      expect(delivered).toBeInstanceOf(Uint8Array);
      expect(Buffer.isBuffer(delivered)).toBe(false);
      expect(delivered).not.toBe(bytes);
      delivered?.fill(7);
      expect(bytes).toEqual(Buffer.from([0, 128, 255]));
    });

    it.each(['throw', 'reject'] as const)('isolates a handler that will %s and continues both subscriptions', async (failure) => {
      startConnected();
      const failing = jest.fn<ReturnType<MessageHandler>, Parameters<MessageHandler>>();
      if (failure === 'throw') failing.mockImplementationOnce(() => { throw sensitiveError(); });
      else failing.mockRejectedValueOnce(sensitiveError());
      const healthy = jest.fn<void, Parameters<MessageHandler>>();
      await service.subscribe(topic, failing);
      await service.subscribe(otherTopic, healthy);
      expect(() => {
        client.emit('message', topic, Buffer.from(payload));
        client.emit('message', otherTopic, Buffer.from([1]));
      }).not.toThrow();
      await flushMessages();
      expect(logs.error).toHaveBeenCalledTimes(1);
      expect(logs.error).toHaveBeenCalledWith('MQTT message handler failed');
      expect(healthy).toHaveBeenCalledTimes(1);
      client.emit('message', topic, Buffer.from([2]));
      client.emit('message', otherTopic, Buffer.from([3]));
      await flushMessages();
      expect(failing).toHaveBeenCalledTimes(2);
      expect(healthy).toHaveBeenCalledTimes(2);
      expect(service.getConnectionStatus()).toBe('up');
    });

    it.each<[string, ISubscriptionGrant[]]>([
      ['denied SUBACK', [{ topic, qos: 128 }]],
      ['QoS 0 downgrade', [{ topic, qos: 0 }]],
      ['unexpected QoS 2', [{ topic, qos: 2 }]],
      ['missing grant', []],
      ['wrong topic', [{ topic: otherTopic, qos: 1 }]],
      ['multiple grants', [{ topic, qos: 1 }, { topic: otherTopic, qos: 1 }]],
    ])('rejects a %s, removes delivery intent and permits retry', async (_label, grants) => {
      startConnected();
      const rejectedHandler = jest.fn();
      client.subscribeAsync.mockResolvedValueOnce(grants);
      expectSanitized(await resultOf(service.subscribe(topic, rejectedHandler)), 'SUBSCRIBE_FAILED');
      client.emit('message', topic, Buffer.from(payload));
      client.goOffline();
      client.goOnline();
      await flushMessages();
      expect(rejectedHandler).not.toHaveBeenCalled();
      expect(client.subscribeAsync).toHaveBeenCalledTimes(1);
      const replacement = jest.fn();
      await service.subscribe(topic, replacement);
      client.emit('message', topic, Buffer.from(payload));
      await flushMessages();
      expect(replacement).toHaveBeenCalledTimes(1);
    });

    it('rejects duplicate pending and acknowledged subscriptions without replacing the original handler', async () => {
      startConnected();
      const ack = deferred<ISubscriptionGrant[]>();
      client.subscribeAsync.mockReturnValueOnce(ack.promise);
      const original = jest.fn();
      const duplicate = jest.fn();
      const subscribing = service.subscribe(topic, original);
      expectSanitized(await resultOf(service.subscribe(topic, duplicate)), 'ALREADY_SUBSCRIBED');
      ack.resolve([{ topic, qos: 1 }]);
      await subscribing;
      expectSanitized(await resultOf(service.subscribe(topic, duplicate)), 'ALREADY_SUBSCRIBED');
      client.emit('message', topic, Buffer.from(payload));
      await flushMessages();
      expect(client.subscribeAsync).toHaveBeenCalledTimes(1);
      expect(original).toHaveBeenCalledTimes(1);
      expect(duplicate).not.toHaveBeenCalled();
    });

    it.each(['different callback', 'same callback'] as const)('preserves re-registration using the %s when an older pending subscription fails', async (reuse) => {
      startConnected();
      const ack = deferred<ISubscriptionGrant[]>();
      client.subscribeAsync.mockReturnValueOnce(ack.promise);
      const oldHandler = jest.fn();
      const oldResult = resultOf(service.subscribe(topic, oldHandler));
      await service.unsubscribe(topic);
      const replacement = reuse === 'same callback' ? oldHandler : jest.fn();
      await service.subscribe(topic, replacement);
      ack.reject(sensitiveError());
      expectSanitized(await oldResult, 'SUBSCRIBE_FAILED');
      expect(oldHandler).not.toHaveBeenCalled();
      client.emit('message', topic, Buffer.from(payload));
      await flushMessages();
      expect(replacement).toHaveBeenCalledTimes(1);
    });

    it('removes local delivery before UNSUBACK and does not restore an unsubscribed topic', async () => {
      startConnected();
      const handler = jest.fn();
      await service.subscribe(topic, handler);
      const ack = deferred<Awaited<ReturnType<MqttClient['unsubscribeAsync']>>>();
      client.unsubscribeAsync.mockReturnValueOnce(ack.promise);
      const settled = jest.fn();
      const unsubscribing = service.unsubscribe(topic).then(settled);
      client.emit('message', topic, Buffer.from(payload));
      await flushMessages();
      expect(handler).not.toHaveBeenCalled();
      expect(settled).not.toHaveBeenCalled();
      expect(client.unsubscribeAsync).toHaveBeenCalledTimes(1);
      expect(client.unsubscribeAsync).toHaveBeenCalledWith(topic);
      ack.resolve({ cmd: 'unsuback', messageId: 4, granted: [0] });
      await unsubscribing;
      await service.unsubscribe(topic);
      client.goOffline();
      client.goOnline();
      expect(client.subscribeAsync).toHaveBeenCalledTimes(1);
      expect(client.unsubscribeAsync).toHaveBeenCalledTimes(1);
      await service.subscribe(topic, jest.fn());
      expect(client.subscribeAsync).toHaveBeenCalledTimes(2);
    });

    it('allows unsubscribe while offline and removes reconnect intent without a broker call', async () => {
      startConnected();
      const handler = jest.fn();
      await service.subscribe(topic, handler);
      client.goOffline();
      await service.unsubscribe(topic);
      await service.unsubscribe(topic);
      client.goOnline();
      client.emit('message', topic, Buffer.from(payload));
      await flushMessages();
      expect(client.unsubscribeAsync).not.toHaveBeenCalled();
      expect(client.subscribeAsync).toHaveBeenCalledTimes(1);
      expect(handler).not.toHaveBeenCalled();
    });

    it('treats unsubscribe of an unknown topic before startup as an idempotent no-op', async () => {
      await expect(service.unsubscribe(topic)).resolves.toBeUndefined();
      expect(connect).not.toHaveBeenCalled();
      expect(client.unsubscribeAsync).not.toHaveBeenCalled();
    });

    it('restores all active subscriptions once per reconnect on the same client without duplicate delivery', async () => {
      startConnected();
      const first = jest.fn();
      const second = jest.fn();
      await service.subscribe(topic, first);
      await service.subscribe(otherTopic, second);
      for (let attempt = 0; attempt < 2; attempt++) {
        client.goOffline();
        client.emit('reconnect');
        service.onModuleInit();
        expect(client.subscribeAsync).toHaveBeenCalledTimes(2 + attempt * 2);
        client.goOnline();
        await flushMessages();
        client.emit('message', topic, Buffer.from([attempt]));
        client.emit('message', otherTopic, Buffer.from([attempt]));
        await flushMessages();
      }
      expect(client.subscribeAsync.mock.calls).toEqual(Array.from({ length: 3 }, () => [
        [topic, { qos: 1 }], [otherTopic, { qos: 1 }],
      ]).flat());
      expect(first).toHaveBeenCalledTimes(2);
      expect(second).toHaveBeenCalledTimes(2);
      expect(connect).toHaveBeenCalledTimes(1);
      expect(client.listenerCount('message')).toBe(1);
      expect(client.publishAsync).not.toHaveBeenCalled();
    });

    it('isolates restore failure, logs no broker details and retries the subscription on the next connection', async () => {
      startConnected();
      const handler = jest.fn();
      await service.subscribe(topic, handler);
      client.subscribeAsync.mockRejectedValueOnce(sensitiveError());
      client.goOffline();
      client.goOnline();
      await flushMessages();
      expect(logs.error).toHaveBeenCalledTimes(1);
      expect(logs.error).toHaveBeenCalledWith('MQTT subscription restore failed; check broker permissions');
      client.goOffline();
      client.goOnline();
      await flushMessages();
      expect(client.subscribeAsync).toHaveBeenCalledTimes(3);
      client.emit('message', topic, Buffer.from(payload));
      await flushMessages();
      expect(handler).toHaveBeenCalledTimes(1);
    });
  });

  type Operation = 'publish' | 'subscribe' | 'unsubscribe';
  const operations: Operation[] = ['publish', 'subscribe', 'unsubscribe'];

  function invoke(operation: Operation, handler: MessageHandler, requestedTopic = topic): Promise<void> {
    if (operation === 'publish') return service.publish(requestedTopic, payload);
    if (operation === 'subscribe') return service.subscribe(requestedTopic, handler);
    return service.unsubscribe(requestedTopic);
  }

  async function beginPending(operation: Operation, requestedTopic = topic) {
    const handler = jest.fn<void, Parameters<MessageHandler>>();
    if (operation === 'unsubscribe') await service.subscribe(requestedTopic, handler);
    const ack = deferred<Awaited<ReturnType<MqttClient['publishAsync']>>>();
    const suback = deferred<ISubscriptionGrant[]>();
    if (operation === 'publish') client.publishAsync.mockReturnValueOnce(ack.promise);
    else if (operation === 'subscribe') client.subscribeAsync.mockReturnValueOnce(suback.promise);
    else client.unsubscribeAsync.mockReturnValueOnce(ack.promise);
    const settled = jest.fn();
    const outcome = resultOf(invoke(operation, handler, requestedTopic)).then((result) => {
      settled();
      return result;
    });
    return {
      outcome, settled, handler,
      resolve: () => {
        if (operation === 'subscribe') suback.resolve([{ topic: requestedTopic, qos: 1 }]);
        else ack.resolve(undefined);
      },
      reject: () => {
        if (operation === 'subscribe') suback.reject(sensitiveError());
        else ack.reject(sensitiveError());
      },
    };
  }

  describe.each(operations)('%s failures and pending acknowledgements', (operation) => {
    it.each(['throw', 'reject'] as const)('sanitizes a synchronous or asynchronous library failure: %s', async (failure) => {
      startConnected();
      const handler = jest.fn();
      if (operation === 'unsubscribe') await service.subscribe(topic, handler);
      const method = {
        publish: client.publishAsync, subscribe: client.subscribeAsync, unsubscribe: client.unsubscribeAsync,
      }[operation];
      method.mockImplementationOnce((): Promise<never> => {
        if (failure === 'throw') throw sensitiveError();
        return Promise.reject(sensitiveError());
      });
      const codes = {
        publish: 'PUBLISH_FAILED', subscribe: 'SUBSCRIBE_FAILED', unsubscribe: 'UNSUBSCRIBE_FAILED',
      } as const;
      expectSanitized(await resultOf(invoke(operation, handler)), codes[operation]);
      client.emit('message', topic, Buffer.from(payload));
      await flushMessages();
      expect(handler).not.toHaveBeenCalled();
      if (operation !== 'publish') {
        const callsBeforeReconnect = client.subscribeAsync.mock.calls.length;
        client.goOffline();
        client.goOnline();
        expect(client.subscribeAsync).toHaveBeenCalledTimes(callsBeforeReconnect);
        await service.subscribe(topic, handler);
      } else await service.publish(topic, payload);
    });

    it.each(['acknowledge', 'reject'] as const)('times out at ten seconds and safely ignores a late broker %s', async (lateResult) => {
      useFakeTimers();
      startConnected();
      const pending = await beginPending(operation);
      await jest.advanceTimersByTimeAsync(9999);
      expect(pending.settled).not.toHaveBeenCalled();
      await jest.advanceTimersByTimeAsync(1);
      const error = await pending.outcome;
      expectSanitized(error, 'TIMEOUT');
      expect(jest.getTimerCount()).toBe(0);
      if (lateResult === 'acknowledge') pending.resolve();
      else pending.reject();
      await jest.advanceTimersByTimeAsync(0);
      expect(pending.settled).toHaveBeenCalledTimes(1);
      expect(await pending.outcome).toBe(error);
      client.emit('message', topic, Buffer.from(payload));
      await flushMessages();
      expect(pending.handler).not.toHaveBeenCalled();

      const subscriptionsBeforeReconnect = client.subscribeAsync.mock.calls.length;
      client.goOffline();
      client.goOnline();
      expect(client.subscribeAsync).toHaveBeenCalledTimes(subscriptionsBeforeReconnect);
      await service.publish(topic, payload);
      if (operation !== 'publish') await service.subscribe(topic, jest.fn());
      expect(jest.getTimerCount()).toBe(0);
    });

    it('rejects immediately on disconnect, ignores a late acknowledgement and permits recovery', async () => {
      useFakeTimers();
      startConnected();
      const pending = await beginPending(operation);
      client.goOffline();
      expectSanitized(await pending.outcome, 'CONNECTION_LOST');
      expect(jest.getTimerCount()).toBe(0);
      pending.resolve();
      await jest.advanceTimersByTimeAsync(0);
      const subscriptionsBeforeReconnect = client.subscribeAsync.mock.calls.length;
      client.goOnline();
      expect(client.subscribeAsync).toHaveBeenCalledTimes(subscriptionsBeforeReconnect);
      client.emit('message', topic, Buffer.from(payload));
      await flushMessages();
      expect(pending.handler).not.toHaveBeenCalled();
      expect(pending.settled).toHaveBeenCalledTimes(1);
      await service.publish(topic, payload);
      if (operation !== 'publish') await service.subscribe(topic, jest.fn());
    });
  });

  describe('acknowledgement races', () => {
    it.each(['connection generation', 'connected flag'] as const)('rejects a SUBACK when the %s changes before its continuation runs', async (change) => {
      startConnected();
      const pending = await beginPending('subscribe');
      pending.resolve();
      if (change === 'connection generation') {
        client.goOffline();
        client.goOnline();
      } else client.connected = false;
      expectSanitized(await pending.outcome, 'CONNECTION_LOST');
      client.emit('message', topic, Buffer.from(payload));
      await flushMessages();
      expect(pending.handler).not.toHaveBeenCalled();
    });
  });

  describe('bounded shutdown', () => {
    it('closes gracefully once, stops reconnects and delivery, and rejects new work immediately', async () => {
      useFakeTimers();
      startConnected();
      const handler = jest.fn();
      const externalListener = jest.fn();
      await service.subscribe(topic, handler);
      client.on('message', externalListener);
      const ended = deferred<void>();
      client.endAsync.mockReturnValueOnce(ended.promise);
      const shutdown = service.onModuleDestroy();
      expect(service.onModuleDestroy()).toBe(shutdown);
      expect(service.getConnectionStatus()).toBe('down');
      expect(client.options.reconnectPeriod).toBe(0);
      expect(client.listenerCount('message')).toBe(1);
      expectSanitized(await resultOf(service.publish(topic, payload)), 'SHUTTING_DOWN');
      expectSanitized(await resultOf(service.subscribe(otherTopic, jest.fn())), 'SHUTTING_DOWN');
      expectSanitized(await resultOf(service.unsubscribe(topic)), 'SHUTTING_DOWN');
      client.goOnline();
      client.emit('message', topic, Buffer.from(payload));
      service.onModuleInit();
      await jest.advanceTimersByTimeAsync(0);
      expect(handler).not.toHaveBeenCalled();
      expect(externalListener).toHaveBeenCalledTimes(1);
      expect(client.subscribeAsync).toHaveBeenCalledTimes(1);
      expect(client.publishAsync).not.toHaveBeenCalled();
      expect(client.unsubscribeAsync).not.toHaveBeenCalled();
      expect(connect).toHaveBeenCalledTimes(1);
      expect(client.endAsync).toHaveBeenCalledTimes(1);
      expect(client.endAsync).toHaveBeenCalledWith(false);
      ended.resolve(undefined);
      await shutdown;
      expect(service.onModuleDestroy()).toBe(shutdown);
      service.onModuleInit();
      expect(connect).toHaveBeenCalledTimes(1);
      expect(client.stream.destroy).not.toHaveBeenCalled();
      expect(jest.getTimerCount()).toBe(0);
    });

    it('drains publish, subscribe and unsubscribe acknowledgements before ending gracefully', async () => {
      useFakeTimers();
      startConnected();
      const publishing = await beginPending('publish');
      const subscribing = await beginPending('subscribe');
      const unsubscribing = await beginPending('unsubscribe', otherTopic);
      const shutdown = service.onModuleDestroy();
      await jest.advanceTimersByTimeAsync(2999);
      expect(client.endAsync).not.toHaveBeenCalled();
      publishing.resolve();
      subscribing.resolve();
      unsubscribing.resolve();
      await expect(Promise.all([publishing.outcome, subscribing.outcome, unsubscribing.outcome]))
        .resolves.toEqual([undefined, undefined, undefined]);
      await shutdown;
      expect(client.endAsync).toHaveBeenCalledTimes(1);
      expect(client.endAsync).toHaveBeenCalledWith(false);
      expect(client.stream.destroy).not.toHaveBeenCalled();
      expect(jest.getTimerCount()).toBe(0);
    });

    it('forces end after a three-second drain and rejects every pending operation without waiting for late acknowledgements', async () => {
      useFakeTimers();
      startConnected();
      const pending = [
        await beginPending('publish'),
        await beginPending('subscribe'),
        await beginPending('unsubscribe', otherTopic),
      ];
      const shutdown = service.onModuleDestroy();
      await jest.advanceTimersByTimeAsync(2999);
      expect(client.endAsync).not.toHaveBeenCalled();
      for (const operation of pending) expect(operation.settled).not.toHaveBeenCalled();
      await jest.advanceTimersByTimeAsync(1);
      await shutdown;
      for (const operation of pending) expectSanitized(await operation.outcome, 'SHUTTING_DOWN');
      expect(client.endAsync).toHaveBeenCalledTimes(1);
      expect(client.endAsync).toHaveBeenCalledWith(true);
      expect(client.stream.destroy).not.toHaveBeenCalled();
      for (const operation of pending) operation.resolve();
      await jest.advanceTimersByTimeAsync(10000);
      for (const operation of pending) expect(operation.settled).toHaveBeenCalledTimes(1);
      expect(jest.getTimerCount()).toBe(0);
      expect(service.getConnectionStatus()).toBe('down');
    });

    it.each(['connected', 'no broker'] as const)('destroys a stuck transport after the three-second end deadline when %s', async (state) => {
      useFakeTimers();
      service.onModuleInit();
      if (state === 'connected') client.goOnline();
      const ended = deferred<void>();
      client.endAsync.mockReturnValueOnce(ended.promise);
      const finished = jest.fn();
      const shutdown = service.onModuleDestroy().then(finished);
      await jest.advanceTimersByTimeAsync(0);
      expect(client.endAsync).toHaveBeenCalledTimes(1);
      expect(client.endAsync).toHaveBeenCalledWith(state === 'no broker');
      await jest.advanceTimersByTimeAsync(2999);
      expect(finished).not.toHaveBeenCalled();
      expect(client.stream.destroy).not.toHaveBeenCalled();
      await jest.advanceTimersByTimeAsync(1);
      await shutdown;
      expect(client.stream.destroy).toHaveBeenCalledTimes(1);
      expect(logs.warn).toHaveBeenCalledWith('MQTT shutdown deadline reached; closing transport');
      expect(service.getConnectionStatus()).toBe('down');
      ended.reject(sensitiveError());
      await jest.advanceTimersByTimeAsync(0);
      expect(client.endAsync).toHaveBeenCalledTimes(1);
      expect(client.stream.destroy).toHaveBeenCalledTimes(1);
      expect(jest.getTimerCount()).toBe(0);
    });

    it('bounds a stalled drain plus stalled forced end to six seconds without a second end call', async () => {
      useFakeTimers();
      startConnected();
      const pending = await beginPending('publish');
      client.endAsync.mockReturnValueOnce(deferred<void>().promise);
      const finished = jest.fn();
      const shutdown = service.onModuleDestroy().then(finished);
      await jest.advanceTimersByTimeAsync(3000);
      expectSanitized(await pending.outcome, 'SHUTTING_DOWN');
      expect(client.endAsync).toHaveBeenCalledTimes(1);
      expect(client.endAsync).toHaveBeenCalledWith(true);
      await jest.advanceTimersByTimeAsync(2999);
      expect(finished).not.toHaveBeenCalled();
      expect(client.stream.destroy).not.toHaveBeenCalled();
      await jest.advanceTimersByTimeAsync(1);
      await shutdown;
      expect(client.stream.destroy).toHaveBeenCalledTimes(1);
      expect(client.endAsync).toHaveBeenCalledTimes(1);
      expect(jest.getTimerCount()).toBe(0);
      pending.reject();
      await jest.advanceTimersByTimeAsync(0);
      expect(pending.settled).toHaveBeenCalledTimes(1);
    });

    it.each(['throw', 'reject'] as const)('destroys the stream when end will %s, resolves shutdown and sanitizes the log', async (failure) => {
      useFakeTimers();
      startConnected();
      if (failure === 'throw') client.endAsync.mockImplementationOnce(() => { throw sensitiveError(); });
      else client.endAsync.mockRejectedValueOnce(sensitiveError());
      await expect(service.onModuleDestroy()).resolves.toBeUndefined();
      expect(client.endAsync).toHaveBeenCalledTimes(1);
      expect(client.endAsync).toHaveBeenCalledWith(false);
      expect(client.stream.destroy).toHaveBeenCalledTimes(1);
      expect(logs.warn).toHaveBeenCalledWith('MQTT shutdown failed; closing transport');
      expect(service.getConnectionStatus()).toBe('down');
      expect(jest.getTimerCount()).toBe(0);
    });
  });


  describe('UNSUBACK results', () => {
    it.each([{ granted: [0x80] }, { granted: [0x87] }, { granted: [0, 0x80] }])('rejects broker denial $granted while removing delivery and reconnect intent', async ({ granted }) => {
      startConnected();
      const handler = jest.fn();
      await service.subscribe(topic, handler);
      client.unsubscribeAsync.mockResolvedValueOnce({ cmd: 'unsuback', messageId: 5, granted });
      expectSanitized(await resultOf(service.unsubscribe(topic)), 'UNSUBSCRIBE_FAILED');
      client.emit('message', topic, Buffer.from(payload));
      client.goOffline();
      client.goOnline();
      await flushMessages();
      expect(handler).not.toHaveBeenCalled();
      expect(client.subscribeAsync).toHaveBeenCalledTimes(1);
      await service.subscribe(topic, handler);
      client.emit('message', topic, Buffer.from(payload));
      await flushMessages();
      expect(handler).toHaveBeenCalledTimes(1);
    });

    it.each([0, 0x11])('accepts successful UNSUBACK reason code %i', async (code) => {
      startConnected();
      await service.subscribe(topic, jest.fn());
      client.unsubscribeAsync.mockResolvedValueOnce({ cmd: 'unsuback', messageId: 6, granted: [code] });
      await expect(service.unsubscribe(topic)).resolves.toBeUndefined();
      expect(client.unsubscribeAsync).toHaveBeenCalledWith(topic);
    });
  });

  describe('async handler shutdown drain', () => {
    it.each(['resolve', 'reject'] as const)('waits for an already received handler to %s before graceful end', async (completion) => {
      useFakeTimers();
      startConnected();
      const handling = deferred<void>();
      const handler = jest.fn<ReturnType<MessageHandler>, Parameters<MessageHandler>>().mockReturnValue(handling.promise);
      await service.subscribe(topic, handler);
      client.emit('message', topic, Buffer.from(payload));
      // Shutdown starts before the queued handler itself has run.
      const shutdown = service.onModuleDestroy();
      await jest.advanceTimersByTimeAsync(2999);
      expect(handler).toHaveBeenCalledTimes(1);
      expect(client.endAsync).not.toHaveBeenCalled();
      if (completion === 'resolve') handling.resolve(undefined);
      else handling.reject(sensitiveError());
      await shutdown;
      expect(client.endAsync).toHaveBeenCalledTimes(1);
      expect(client.endAsync).toHaveBeenCalledWith(false);
      expect(client.stream.destroy).not.toHaveBeenCalled();
      expect(jest.getTimerCount()).toBe(0);
      if (completion === 'reject') expect(logs.error).toHaveBeenCalledWith('MQTT message handler failed');
    });

    it('bounds a stuck handler to the drain deadline and isolates a rejection after shutdown', async () => {
      useFakeTimers();
      startConnected();
      const handling = deferred<void>();
      const handler = jest.fn<ReturnType<MessageHandler>, Parameters<MessageHandler>>().mockReturnValue(handling.promise);
      await service.subscribe(topic, handler);
      client.emit('message', topic, Buffer.from(payload));
      const shutdown = service.onModuleDestroy();
      await jest.advanceTimersByTimeAsync(2999);
      expect(client.endAsync).not.toHaveBeenCalled();
      await jest.advanceTimersByTimeAsync(1);
      await shutdown;
      expect(client.endAsync).toHaveBeenCalledTimes(1);
      expect(client.endAsync).toHaveBeenCalledWith(true);
      expect(client.stream.destroy).not.toHaveBeenCalled();
      handling.reject(sensitiveError());
      client.emit('message', topic, Buffer.from(payload));
      await jest.advanceTimersByTimeAsync(0);
      expect(handler).toHaveBeenCalledTimes(1);
      expect(logs.error).toHaveBeenCalledWith('MQTT message handler failed');
      expect(jest.getTimerCount()).toBe(0);
    });
  });

});
