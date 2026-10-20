import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MESSAGE_SUBSCRIBER, type MessageSubscriberPort } from '../../../../shared/application/ports/message-subscriber.port';
import type { Environment } from '../../../../config/environment';
import {
  NODE_ACTIVITY_REPOSITORY,
  type NodeActivityRepository,
} from '../../application/ports/node-activity.repository';
import { HandleNodeHeartbeatUseCase } from '../../application/handle-node-heartbeat.use-case';
import { NodeNotFoundError, InvalidHeartbeatPayloadError } from '../../domain/node-status';
import type { NodeHeartbeatSubscriberPort } from '../../application/ports/node-heartbeat-subscriber.port';

export const HEARTBEAT_TOPIC_PREFIX = 'netguard/nodes/';
export const HEARTBEAT_TOPIC_SUFFIX = '/heartbeat';

export function buildHeartbeatTopic(nodeId: string): string {
  return `${HEARTBEAT_TOPIC_PREFIX}${nodeId}${HEARTBEAT_TOPIC_SUFFIX}`;
}

export function extractNodeIdFromTopic(topic: string): string | null {
  if (!topic.startsWith(HEARTBEAT_TOPIC_PREFIX) || !topic.endsWith(HEARTBEAT_TOPIC_SUFFIX)) {
    return null;
  }
  const middle = topic.slice(HEARTBEAT_TOPIC_PREFIX.length, -HEARTBEAT_TOPIC_SUFFIX.length);
  return middle.length > 0 && !middle.includes('/') ? middle : null;
}

@Injectable()
export class NodeHeartbeatMqttConsumer implements OnModuleInit, OnModuleDestroy, NodeHeartbeatSubscriberPort {
  private readonly logger = new Logger(NodeHeartbeatMqttConsumer.name);
  private readonly subscribedTopics = new Set<string>();

  constructor(
    @Inject(MESSAGE_SUBSCRIBER) private readonly subscriber: MessageSubscriberPort,
    private readonly handleHeartbeat: HandleNodeHeartbeatUseCase,
    @Inject(NODE_ACTIVITY_REPOSITORY) private readonly nodes: NodeActivityRepository,
    private readonly config: ConfigService<Environment, true>,
  ) {}

  async onModuleInit(): Promise<void> {
    if (!this.config.get('MQTT_ENABLED', { infer: true })) {
      return;
    }

    try {
      const existingNodes = await this.nodes.findAll();
      for (const node of existingNodes) {
        await this.subscribeNode(node.nodeId).catch((error: unknown) => {
          this.logger.warn(`Failed to subscribe to heartbeat for node '${node.nodeId}': ${error instanceof Error ? error.message : String(error)}`);
        });
      }
    } catch (error: unknown) {
      this.logger.error('Failed to initialize heartbeat subscriptions from database', error instanceof Error ? error.stack : String(error));
    }
  }

  async subscribeNode(nodeId: string): Promise<void> {
    if (!this.config.get('MQTT_ENABLED', { infer: true })) {
      return;
    }

    const topic = buildHeartbeatTopic(nodeId);
    if (this.subscribedTopics.has(topic)) {
      return;
    }

    try {
      await this.subscriber.subscribe(topic, this.onMessage);
      this.subscribedTopics.add(topic);
      this.logger.debug?.(`Subscribed to heartbeat topic '${topic}'`);
    } catch (error: unknown) {
      this.logger.warn(`Cannot subscribe to heartbeat topic '${topic}': ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  readonly onMessage = async (topic: string, payloadBytes: Uint8Array): Promise<void> => {
    let parsed: unknown;
    try {
      const text = Buffer.from(payloadBytes).toString('utf8');
      parsed = JSON.parse(text);
    } catch {
      this.logger.warn(`Rejected malformed JSON heartbeat payload on topic '${topic}'`);
      return;
    }

    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      this.logger.warn(`Rejected non-object heartbeat payload on topic '${topic}'`);
      return;
    }

    const topicNodeId = extractNodeIdFromTopic(topic);
    const data = parsed as Record<string, unknown>;
    const payloadNodeId = typeof data.nodeId === 'string' ? data.nodeId : undefined;
    const targetNodeId = payloadNodeId ?? topicNodeId;

    if (!targetNodeId) {
      this.logger.warn(`Heartbeat message on topic '${topic}' missing valid nodeId`);
      return;
    }

    if (topicNodeId && payloadNodeId && topicNodeId !== payloadNodeId) {
      this.logger.warn(`Heartbeat topic nodeId '${topicNodeId}' does not match payload nodeId '${payloadNodeId}'`);
      return;
    }

    try {
      await this.handleHeartbeat.execute({
        nodeId: targetNodeId,
        timestamp: typeof data.timestamp === 'string' ? data.timestamp : undefined,
      });
      this.logger.debug?.(`Heartbeat processed for node '${targetNodeId}'`);
    } catch (error) {
      if (error instanceof NodeNotFoundError) {
        this.logger.warn(`Heartbeat rejected for unknown node '${targetNodeId}'. Device must register first.`);
        return;
      }
      if (error instanceof InvalidHeartbeatPayloadError) {
        this.logger.warn(`Heartbeat rejected with invalid payload for node '${targetNodeId}': ${error.message}`);
        return;
      }
      this.logger.error(`Error processing heartbeat for node '${targetNodeId}'`, error instanceof Error ? error.stack : error);
    }
  };

  async onModuleDestroy(): Promise<void> {
    for (const topic of this.subscribedTopics) {
      await this.subscriber.unsubscribe(topic).catch(() => {});
    }
    this.subscribedTopics.clear();
  }
}
