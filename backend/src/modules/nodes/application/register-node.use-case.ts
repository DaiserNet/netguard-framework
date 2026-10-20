import type { Esp32Node, NodeRegistration } from '../domain/entities/esp32-node';
import { validateNodeRegistration } from '../domain/node-registration';
import type { NodeRepository } from './ports/node.repository';
import type { NodeHeartbeatSubscriberPort } from './ports/node-heartbeat-subscriber.port';

export class RegisterNodeUseCase {
  constructor(
    private readonly nodes: NodeRepository,
    private readonly subscriber?: NodeHeartbeatSubscriberPort,
  ) {}

  async execute(input: NodeRegistration): Promise<Esp32Node> {
    validateNodeRegistration(input);
    const node = await this.nodes.register({
      nodeId: input.nodeId,
      firmwareVersion: input.firmwareVersion,
      ip: input.ip,
      logicalSegment: input.logicalSegment,
    });
    if (this.subscriber) {
      await this.subscriber.subscribeNode(node.nodeId).catch(() => {});
    }
    return node;
  }
}
