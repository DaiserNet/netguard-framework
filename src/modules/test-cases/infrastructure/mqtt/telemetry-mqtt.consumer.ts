import { Inject, Injectable, Logger, type OnModuleInit, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Environment } from '../../../../config/environment';
import { MESSAGE_SUBSCRIBER, type MessageSubscriberPort } from '../../../../shared/application/ports/message-subscriber.port';
import { NODE_ACTIVITY_REPOSITORY, type NodeActivityRepository } from '../../../nodes/application/ports/node-activity.repository';
import { NODE_ID_PATTERN, NODE_ID_MAX_LENGTH } from '../../../nodes/domain/node-registration';
import { ReceiveTelemetryUseCase } from '../../application/receive-telemetry.use-case';
import { InvalidTelemetryError } from '../../domain/telemetry-event';

@Injectable()
export class TelemetryMqttConsumer implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TelemetryMqttConsumer.name);
  private readonly topics = new Set<string>();
  private timer?: NodeJS.Timeout;
  private refresh?: Promise<void>;
  private closing = false;

  constructor(
    @Inject(MESSAGE_SUBSCRIBER) private readonly subscriber: MessageSubscriberPort,
    private readonly receive: ReceiveTelemetryUseCase,
    @Inject(NODE_ACTIVITY_REPOSITORY) private readonly nodes: NodeActivityRepository,
    private readonly config: ConfigService<Environment, true>,
  ) {}

  async onModuleInit(): Promise<void> {
    if (!this.config.get('MQTT_ENABLED', { infer: true })) return;
    await this.refreshSubscriptions();
    if (this.closing) return;
    // Exact topics preserve HU-004's port and ACLs. Retry offline startup and discover new registrations.
    this.timer = setInterval(() => { void this.refreshSubscriptions(); }, 1000);
    this.timer.unref();
  }

  async refreshSubscriptions(): Promise<void> {
    if (this.closing || !this.config.get('MQTT_ENABLED', { infer: true })) return;
    this.refresh ??= this.subscribeKnownNodes().finally(() => { this.refresh = undefined; });
    await this.refresh;
  }

  private async subscribeKnownNodes(): Promise<void> {
    try {
      for (const node of await this.nodes.findAll()) {
        if (this.closing) break;
        if (node.nodeId.length > NODE_ID_MAX_LENGTH || !NODE_ID_PATTERN.test(node.nodeId)) continue;
        const topic = 'netguard/nodes/' + node.nodeId + '/telemetry';
        if (this.topics.has(topic)) continue;
        try {
          await this.subscriber.subscribe(topic, this.onMessage);
          this.topics.add(topic);
        } catch {
          this.logger.warn('Telemetry subscription unavailable; will retry');
        }
      }
    } catch {
      this.logger.error('Telemetry subscription discovery failed');
    }
  }

  readonly onMessage = async (topic: string, bytes: Uint8Array): Promise<void> => {
    if (this.closing) return;
    const match = /^netguard\/nodes\/([^/]+)\/telemetry$/.exec(topic);
    if (!match) { this.logger.warn('Telemetry rejected: INVALID_TOPIC'); return; }
    let data: unknown;
    try {
      data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    } catch {
      this.logger.warn('Telemetry rejected: INVALID_JSON');
      return;
    }
    if (typeof data !== 'object' || data === null || Array.isArray(data)
      || (data as Record<string, unknown>).nodeId !== match[1]) {
      this.logger.warn('Telemetry rejected: TOPIC_NODE_MISMATCH');
      return;
    }
    try {
      await this.receive.execute(data);
    } catch (error: unknown) {
      if (error instanceof InvalidTelemetryError) this.logger.warn(error.message);
      else this.logger.error('Telemetry processing failed: INTERNAL_ERROR');
    }
  };

  async onModuleDestroy(): Promise<void> {
    this.closing = true;
    clearInterval(this.timer);
    await this.refresh;
    for (const topic of this.topics) await this.subscriber.unsubscribe(topic).catch(() => {});
    this.topics.clear();
  }
}
