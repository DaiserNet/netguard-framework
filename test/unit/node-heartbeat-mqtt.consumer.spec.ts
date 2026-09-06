import { ConfigService } from '@nestjs/config';
import {
  buildHeartbeatTopic,
  extractNodeIdFromTopic,
  NodeHeartbeatMqttConsumer,
} from '../../src/modules/nodes/infrastructure/mqtt/node-heartbeat-mqtt.consumer';
import type { MessageSubscriberPort } from '../../src/shared/application/ports/message-subscriber.port';
import type { HandleNodeHeartbeatUseCase } from '../../src/modules/nodes/application/handle-node-heartbeat.use-case';
import type { NodeActivityRepository } from '../../src/modules/nodes/application/ports/node-activity.repository';
import { InvalidHeartbeatPayloadError, NodeNotFoundError } from '../../src/modules/nodes/domain/node-status';

describe('NodeHeartbeatMqttConsumer', () => {
  const nodeId = 'esp32-01';
  const topic = buildHeartbeatTopic(nodeId);

  let subscriber: jest.Mocked<MessageSubscriberPort>;
  let handleHeartbeat: jest.Mocked<HandleNodeHeartbeatUseCase>;
  let repository: jest.Mocked<NodeActivityRepository>;
  let config: ConfigService<never, true>;
  let consumer: NodeHeartbeatMqttConsumer;

  beforeEach(() => {
    subscriber = { subscribe: jest.fn().mockResolvedValue(undefined), unsubscribe: jest.fn().mockResolvedValue(undefined) };
    handleHeartbeat = { execute: jest.fn() } as unknown as jest.Mocked<HandleNodeHeartbeatUseCase>;
    repository = {
      findAll: jest.fn().mockResolvedValue([]),
      findById: jest.fn(),
      updateActivity: jest.fn(),
      updateStatus: jest.fn(),
      findStaleNodes: jest.fn(),
      markInactiveIfStale: jest.fn(),
    };
    config = { get: jest.fn().mockReturnValue(true) } as unknown as ConfigService<never, true>;
    consumer = new NodeHeartbeatMqttConsumer(subscriber, handleHeartbeat, repository, config);
  });

  describe('Topic utilities', () => {
    it('builds topic according to convention netguard/nodes/{nodeId}/heartbeat', () => {
      expect(buildHeartbeatTopic('ESP32-01')).toBe('netguard/nodes/ESP32-01/heartbeat');
    });

    it('extracts nodeId from valid heartbeat topic', () => {
      expect(extractNodeIdFromTopic('netguard/nodes/ESP32-01/heartbeat')).toBe('ESP32-01');
      expect(extractNodeIdFromTopic('netguard/nodes/ESP32-01/telemetry')).toBeNull();
      expect(extractNodeIdFromTopic('invalid/topic')).toBeNull();
    });
  });

  describe('Message reception & use case delegation', () => {
    it('delegates valid message on heartbeat topic to HandleNodeHeartbeatUseCase', async () => {
      const payload = JSON.stringify({ nodeId, timestamp: '2026-09-05T18:00:00.000Z' });
      const payloadBytes = Buffer.from(payload);

      await consumer.onMessage(topic, payloadBytes);

      expect(handleHeartbeat.execute.mock.calls).toEqual([
        [
          {
            nodeId,
            timestamp: '2026-09-05T18:00:00.000Z',
          },
        ],
      ]);
    });

    it('falls back to topic nodeId when payload omits nodeId', async () => {
      const payload = JSON.stringify({ timestamp: '2026-09-05T18:00:00.000Z' });
      await consumer.onMessage(topic, Buffer.from(payload));

      expect(handleHeartbeat.execute.mock.calls).toEqual([
        [
          {
            nodeId,
            timestamp: '2026-09-05T18:00:00.000Z',
          },
        ],
      ]);
    });

    it('rejects message when payload nodeId conflicts with topic nodeId without crashing', async () => {
      const payload = JSON.stringify({ nodeId: 'other-node' });
      await expect(consumer.onMessage(topic, Buffer.from(payload))).resolves.toBeUndefined();

      expect(handleHeartbeat.execute.mock.calls).toHaveLength(0);
    });

    it('rejects malformed JSON payload without crashing', async () => {
      const invalidJson = Buffer.from('not-valid-json{');
      await expect(consumer.onMessage(topic, invalidJson)).resolves.toBeUndefined();

      expect(handleHeartbeat.execute.mock.calls).toHaveLength(0);
    });

    it('rejects empty or non-object JSON payload without crashing', async () => {
      await expect(consumer.onMessage(topic, Buffer.from('null'))).resolves.toBeUndefined();
      await expect(consumer.onMessage(topic, Buffer.from('"just a string"'))).resolves.toBeUndefined();
      await expect(consumer.onMessage(topic, Buffer.from('[]'))).resolves.toBeUndefined();

      expect(handleHeartbeat.execute.mock.calls).toHaveLength(0);
    });

    it('handles NodeNotFoundError (unknown node) gracefully without throwing or crashing', async () => {
      handleHeartbeat.execute.mockRejectedValue(new NodeNotFoundError(nodeId));
      const payload = Buffer.from(JSON.stringify({ nodeId }));

      await expect(consumer.onMessage(topic, payload)).resolves.toBeUndefined();
    });

    it('handles InvalidHeartbeatPayloadError gracefully without throwing or crashing', async () => {
      handleHeartbeat.execute.mockRejectedValue(new InvalidHeartbeatPayloadError('Invalid timestamp'));
      const payload = Buffer.from(JSON.stringify({ nodeId }));

      await expect(consumer.onMessage(topic, payload)).resolves.toBeUndefined();
    });
  });

  describe('Lifecycle & Subscriptions', () => {
    it('subscribes to all existing registered nodes on onModuleInit when MQTT is enabled', async () => {
      repository.findAll = jest.fn().mockResolvedValue([
        { nodeId: 'node-1' },
        { nodeId: 'node-2' },
      ]);

      await consumer.onModuleInit();

      expect(subscriber.subscribe.mock.calls).toEqual([
        [buildHeartbeatTopic('node-1'), consumer.onMessage],
        [buildHeartbeatTopic('node-2'), consumer.onMessage],
      ]);
    });

    it('unsubscribes on onModuleDestroy', async () => {
      await consumer.subscribeNode('node-destroy');
      await consumer.onModuleDestroy();

      expect(subscriber.unsubscribe.mock.calls).toEqual([[buildHeartbeatTopic('node-destroy')]]);
    });
  });
});
