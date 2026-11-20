import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { connect, type MqttClient } from 'mqtt';
import { Environment } from '../../../config/environment';
import { createMqttOptions } from './mqtt.options';
import type { MessagePublisherPort } from '../../application/ports/message-publisher.port';
import type { MessageHandler, MessageSubscriberPort } from '../../application/ports/message-subscriber.port';
import { MessageTransportError, type MessageTransportErrorCode } from '../../application/ports/message-transport.error';

export type MqttStatus = 'up' | 'down' | 'disabled';

@Injectable()
export class MqttService implements OnModuleInit, OnModuleDestroy, MessagePublisherPort, MessageSubscriberPort {
  private readonly logger = new Logger(MqttService.name);
  private client?: MqttClient;
  private closing = false;
  private shutdown?: Promise<void>;
  private generation = 0;
  private readonly handlers = new Map<string, { handler: MessageHandler }>();
  private readonly pending = new Set<Promise<unknown>>();
  private readonly cancellations = new Set<(code: MessageTransportErrorCode) => void>();

  private static readonly AUTHORIZED_WILDCARDS = new Set([
    'netguard/nodes/+/telemetry',
    'netguard/nodes/+/result',
    'netguard/nodes/+/error',
    'netguard/nodes/+/heartbeat',
    'netguard/nodes/+/register',
  ]);

  constructor(private readonly config: ConfigService<Environment, true>) {}

  onModuleInit(): void {
    if (this.client || this.closing) return;
    if (!this.config.get('MQTT_ENABLED', { infer: true })) {
      this.logger.log('Comunicaciones MQTT deshabilitadas por configuracion local');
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
    } catch (error) {
      this.logger.error('Error al inicializar cliente MQTT; verifica certificados TLS', error);
      throw new Error('Fallo al inicializar cliente MQTT; revisa configuracion y certificados', { cause: error });
    }

    this.client.on('connect', () => {
      if (this.closing) return;
      this.generation++;
      this.logger.log('Conexion MQTT 5.0 establecida con exito sobre TLS (puerto seguro)');
      for (const [topic, registration] of this.handlers) {
        void this.subscribeOnBroker(topic).catch(() => {
          if (!this.closing && this.handlers.get(topic) === registration) {
            this.logger.error(`Fallo al restaurar suscripcion MQTT a ${topic}`);
          }
        });
      }
    });

    this.client.on('reconnect', () => this.logger.log('Reconectando al broker MQTT...'));
    this.client.on('error', (err) => this.logger.error('Error en conexion MQTT:', err.message));
    this.client.on('offline', () => this.logger.warn('Broker MQTT offline; en espera de reconexion'));
    this.client.on('close', () => {
      this.generation++;
      this.rejectPending('CONNECTION_LOST');
      if (!this.closing) this.logger.warn('Conexion con broker MQTT cerrada');
    });

    this.client.on('message', this.receiveMessage);
  }

  async publish(topic: string, payload: string | Uint8Array): Promise<void> {
    this.validateTopic(topic);
    const client = this.requireClient();
    try {
      await this.execute(
        () =>
          client.publishAsync(topic, typeof payload === 'string' ? payload : Buffer.from(payload), {
            qos: 1,
            retain: false,
          }),
        'PUBLISH_FAILED',
      );
    } catch (error) {
      this.logger.error(
        `Fallo al publicar mensaje MQTT en '${topic}' (qos: 1, retain: false): ${(error as Error).message}`,
      );
      throw error;
    }
  }

  /**
   * Publica una orden de auditoria hacia `netguard/nodes/{nodeId}/command` con QoS 1 y retain: false (BE-04 / NE-75).
   */
  async publishCommand(nodeId: string, payload: string | Record<string, unknown> | Uint8Array): Promise<void> {
    const cleanNodeId = typeof nodeId === 'string' ? nodeId.trim() : '';
    if (!cleanNodeId || !/^[a-zA-Z0-9_-]{3,50}$/.test(cleanNodeId)) {
      throw new MessageTransportError('INVALID_TOPIC');
    }
    const topic = `netguard/nodes/${cleanNodeId}/command`;
    const serialized =
      typeof payload === 'string' || payload instanceof Uint8Array
        ? payload
        : JSON.stringify(payload);
    await this.publish(topic, serialized);
  }

  async subscribe(topic: string, handler: MessageHandler): Promise<void> {
    this.validateSubscriptionTopic(topic);
    if (this.closing) throw new MessageTransportError('SHUTTING_DOWN');
    if (this.handlers.has(topic)) throw new MessageTransportError('ALREADY_SUBSCRIBED');

    const registration = { handler };
    this.handlers.set(topic, registration);

    if (this.client?.connected) {
      try {
        await this.subscribeOnBroker(topic);
      } catch (error) {
        if (this.handlers.get(topic) === registration) this.handlers.delete(topic);
        throw error;
      }
    }
  }

  async unsubscribe(topic: string): Promise<void> {
    this.validateSubscriptionTopic(topic);
    if (this.closing) throw new MessageTransportError('SHUTTING_DOWN');
    if (!this.handlers.has(topic)) return;

    this.handlers.delete(topic);
    if (!this.client?.connected) return;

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
    const targets: MessageHandler[] = [];
    for (const [filter, reg] of this.handlers) {
      if (this.matchesTopic(filter, topic)) {
        targets.push(reg.handler);
      }
    }
    for (const handler of targets) {
      const handling = Promise.resolve()
        .then(() => handler(topic, new Uint8Array(payload)))
        .catch((err) => {
          this.logger.error(`Error no controlado en el manejador del topico ${topic}:`, err);
        });

      this.pending.add(handling);
      void handling.then(() => this.pending.delete(handling));
    }
  };

  private matchesTopic(filter: string, topic: string): boolean {
    if (filter === topic) return true;
    const filterParts = filter.split('/');
    const topicParts = topic.split('/');
    for (let i = 0; i < filterParts.length; i++) {
      const part = filterParts[i];
      if (part === '#') return i <= topicParts.length;
      if (i >= topicParts.length) return false;
      if (part !== '+' && part !== topicParts[i]) return false;
    }
    return filterParts.length === topicParts.length;
  }

  private async subscribeOnBroker(topic: string): Promise<void> {
    const client = this.requireClient();
    const currentGen = this.generation;
    const grants = await this.execute(() => client.subscribeAsync(topic, { qos: 1 }), 'SUBSCRIBE_FAILED');

    if (currentGen !== this.generation || !client.connected) {
      throw new MessageTransportError('CONNECTION_LOST');
    }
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
    if (
      !topic ||
      /[+#]/u.test(topic) ||
      topic.includes('\0') ||
      Buffer.byteLength(topic, 'utf8') > 65535 ||
      Buffer.from(topic, 'utf8').toString('utf8') !== topic
    ) {
      throw new MessageTransportError('INVALID_TOPIC');
    }
  }

  private validateSubscriptionTopic(topic: string): void {
    if (
      !topic ||
      topic.includes('\0') ||
      Buffer.byteLength(topic, 'utf8') > 65535 ||
      Buffer.from(topic, 'utf8').toString('utf8') !== topic
    ) {
      throw new MessageTransportError('INVALID_TOPIC');
    }
    if (/[+#]/u.test(topic) && !MqttService.AUTHORIZED_WILDCARDS.has(topic)) {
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
        void operation().then(
          (value) => finish(undefined, value),
          () => finish(failure),
        );
      } catch {
        finish(failure);
      }
    });

    this.pending.add(result);
    void result.then(
      () => this.pending.delete(result),
      () => this.pending.delete(result),
    );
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
    client.options.reconnectPeriod = 0;

    let drainTimer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      Promise.allSettled([...this.pending]),
      new Promise<void>((resolve) => {
        drainTimer = setTimeout(resolve, 3000);
      }),
    ]);
    clearTimeout(drainTimer);

    const force = this.pending.size > 0 || !client.connected;
    this.rejectPending('SHUTTING_DOWN');

    let endTimer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        client.endAsync(force),
        new Promise<void>((resolve) => {
          endTimer = setTimeout(() => {
            this.logger.warn('Tiempo limite de cierre MQTT alcanzado; forzando cierre de socket');
            client.stream?.destroy();
            resolve();
          }, 3000);
        }),
      ]);
    } catch {
      this.logger.warn('Fallo al cerrar cliente MQTT de forma limpia; destruyendo stream');
      client.stream?.destroy();
    } finally {
      clearTimeout(endTimer);
      this.client = undefined;
    }
  }
}
