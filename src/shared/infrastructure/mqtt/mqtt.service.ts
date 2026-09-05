import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { connect, type MqttClient } from 'mqtt';
import { Environment } from '../../../config/environment';
import { createMqttOptions } from './mqtt.options';
import type { MqttHealthPort, MqttStatus } from '../../../modules/health/application/ports/mqtt-health.port';
import type { MessagePublisherPort } from '../../application/ports/message-publisher.port';
import type { MessageHandler, MessageSubscriberPort } from '../../application/ports/message-subscriber.port';
import { MessageTransportError, type MessageTransportErrorCode } from '../../application/ports/message-transport.error';

@Injectable()
export class MqttService implements OnModuleInit, OnModuleDestroy, MqttHealthPort, MessagePublisherPort, MessageSubscriberPort {
  private readonly logger = new Logger(MqttService.name);
  private client?: MqttClient;
  private closing = false;
  private shutdown?: Promise<void>;
  private generation = 0;
  private readonly handlers = new Map<string, { handler: MessageHandler }>();
  private readonly pending = new Set<Promise<unknown>>();
  private readonly cancellations = new Set<(code: MessageTransportErrorCode) => void>();

  constructor(private readonly config: ConfigService<Environment, true>) {}

  onModuleInit(): void {
    if (this.client || this.closing) return;
    if (!this.config.get('MQTT_ENABLED', { infer: true })) {
      this.logger.log('MQTT disabled by configuration');
      return;
    }
    const settings = Object.assign(new Environment(), {
      MQTT_CLIENT_ID: this.config.get('MQTT_CLIENT_ID', { infer: true }),
      MQTT_CA_PATH: this.config.get('MQTT_CA_PATH', { infer: true }),
      MQTT_CERT_PATH: this.config.get('MQTT_CERT_PATH', { infer: true }),
      MQTT_KEY_PATH: this.config.get('MQTT_KEY_PATH', { infer: true }),
      MQTT_USERNAME: this.config.get('MQTT_USERNAME', { infer: true }),
      MQTT_PASSWORD: this.config.get('MQTT_PASSWORD', { infer: true }),
    });
    try {
      this.client = connect(this.config.get('MQTT_URL', { infer: true }), createMqttOptions(settings));
    } catch {
      throw new Error('Cannot initialize MQTT; check configuration and TLS files');
    }
    this.client.on('connect', () => {
      if (this.closing) return;
      this.generation++;
      this.logger.log('MQTT 5 connected over TLS');
      for (const [topic, registration] of this.handlers) {
        void this.subscribeOnBroker(topic).catch(() => {
          if (!this.closing && this.handlers.get(topic) === registration) {
            this.logger.error('MQTT subscription restore failed; check broker permissions');
          }
        });
      }
    });
    this.client.on('reconnect', () => this.logger.log('MQTT reconnecting'));
    this.client.on('error', () => this.logger.error('MQTT connection failed; check broker, TLS and credentials'));
    this.client.on('offline', () => this.logger.warn('MQTT offline; reconnecting'));
    this.client.on('close', () => {
      this.generation++;
      this.rejectPending('CONNECTION_LOST');
      if (!this.closing) this.logger.warn('MQTT connection closed');
    });
    this.client.on('message', this.receiveMessage);
  }

  async publish(topic: string, payload: string | Uint8Array): Promise<void> {
    this.validateTopic(topic);
    const client = this.requireClient();
    await this.execute(() => client.publishAsync(topic, typeof payload === 'string' ? payload : Buffer.from(payload), {
      qos: 1, retain: false,
    }), 'PUBLISH_FAILED');
  }

  async subscribe(topic: string, handler: MessageHandler): Promise<void> {
    this.validateTopic(topic);
    this.requireClient();
    if (this.handlers.has(topic)) throw new MessageTransportError('ALREADY_SUBSCRIBED');
    // Register before SUBSCRIBE so an immediate retained delivery cannot be lost.
    const registration = { handler };
    this.handlers.set(topic, registration);
    try {
      await this.subscribeOnBroker(topic);
    } catch (error) {
      if (this.handlers.get(topic) === registration) this.handlers.delete(topic);
      throw error;
    }
  }

  async unsubscribe(topic: string): Promise<void> {
    this.validateTopic(topic);
    if (this.closing) throw new MessageTransportError('SHUTTING_DOWN');
    if (!this.handlers.has(topic)) return;
    // Remove local delivery and reconnection intent even if the connection is down.
    this.handlers.delete(topic);
    if (!this.client?.connected) return; // clean sessions discard the broker subscription.
    const client = this.client;
    const acknowledgement = await this.execute(() => client.unsubscribeAsync(topic), 'UNSUBSCRIBE_FAILED');
    if (acknowledgement?.cmd === 'unsuback' && acknowledgement.granted?.some((code) => code >= 0x80)) {
      throw new MessageTransportError('UNSUBSCRIBE_FAILED');
    }
  }

  getConnectionStatus(): MqttStatus {
    if (!this.config.get('MQTT_ENABLED', { infer: true })) return 'disabled';
    return !this.closing && this.client?.connected ? 'up' : 'down';
  }

  onModuleDestroy(): Promise<void> {
    this.shutdown ??= this.close();
    return this.shutdown;
  }

  private readonly receiveMessage = (topic: string, payload: Buffer): void => {
    if (this.closing) return;
    const handler = this.handlers.get(topic)?.handler;
    if (!handler) return;
    // Never expose MQTT packets; isolate synchronous throws and rejected handlers.
    const handling = Promise.resolve().then(() => handler(topic, new Uint8Array(payload))).catch(() => {
      this.logger.error('MQTT message handler failed');
    });
    this.pending.add(handling);
    void handling.then(() => this.pending.delete(handling));
  };

  private async subscribeOnBroker(topic: string): Promise<void> {
    const client = this.requireClient();
    const generation = this.generation;
    const grants = await this.execute(() => client.subscribeAsync(topic, { qos: 1 }), 'SUBSCRIBE_FAILED');
    if (generation !== this.generation || !client.connected) throw new MessageTransportError('CONNECTION_LOST');
    if (grants.length !== 1 || grants[0]?.topic !== topic || grants[0].qos !== 1) {
      throw new MessageTransportError('SUBSCRIBE_FAILED');
    }
  }

  private requireClient(): MqttClient {
    if (this.closing) throw new MessageTransportError('SHUTTING_DOWN');
    if (!this.client?.connected) throw new MessageTransportError('NOT_CONNECTED');
    return this.client;
  }

  private validateTopic(topic: string): void {
    if (!topic || /[+#]/u.test(topic) || topic.includes('\0') || Buffer.byteLength(topic, 'utf8') > 65535 || Buffer.from(topic, 'utf8').toString('utf8') !== topic) {
      throw new MessageTransportError('INVALID_TOPIC');
    }
  }

  private execute<T>(operation: () => Promise<T>, failure: MessageTransportErrorCode): Promise<T> {
    const result = new Promise<T>((resolve, reject) => {
      let settled = false;
      const finish = (code?: MessageTransportErrorCode, value?: T): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.cancellations.delete(cancel);
        if (code) reject(new MessageTransportError(code));
        else resolve(value as T);
      };
      const cancel = (code: MessageTransportErrorCode): void => finish(code);
      const timer = setTimeout(() => cancel('TIMEOUT'), 10000);
      this.cancellations.add(cancel);
      try {
        void operation().then((value) => finish(undefined, value), () => finish(failure));
      } catch {
        finish(failure);
      }
    });
    this.pending.add(result);
    void result.then(() => this.pending.delete(result), () => this.pending.delete(result));
    return result;
  }

  private rejectPending(code: MessageTransportErrorCode): void {
    for (const cancel of this.cancellations) cancel(code);
  }

  private async close(): Promise<void> {
    this.closing = true;
    const client = this.client;
    if (!client) return;
    this.handlers.clear();
    client.removeListener('message', this.receiveMessage);
    // Stop reconnect scheduling before the bounded drain, but call end only once.
    client.options.reconnectPeriod = 0;
    let drainTimer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      Promise.allSettled([...this.pending]),
      new Promise<void>((resolve) => { drainTimer = setTimeout(resolve, 3000); }),
    ]);
    clearTimeout(drainTimer);
    const force = this.pending.size > 0 || !client.connected;
    this.rejectPending('SHUTTING_DOWN');
    // MQTT.js cannot escalate a second end() call while already disconnecting.
    // Destroy the stream if even the selected end mode does not finish in time.
    let endTimer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        client.endAsync(force),
        new Promise<void>((resolve) => {
          endTimer = setTimeout(() => {
            this.logger.warn('MQTT shutdown deadline reached; closing transport');
            client.stream?.destroy();
            resolve();
          }, 3000);
        }),
      ]);
    } catch {
      this.logger.warn('MQTT shutdown failed; closing transport');
      client.stream?.destroy();
    } finally {
      clearTimeout(endTimer);
      this.client = undefined;
    }
  }
}
