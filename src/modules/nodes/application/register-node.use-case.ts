import type { Esp32Node, NodeRegistration } from '../domain/entities/esp32-node';
import { validateNodeRegistration } from '../domain/node-registration';
import type { NodeRepository } from './ports/node.repository';

export class RegisterNodeUseCase {
  constructor(private readonly nodes: NodeRepository) {}

  async execute(input: NodeRegistration): Promise<Esp32Node> {
    validateNodeRegistration(input);
    return this.nodes.register({
      nodeId: input.nodeId,
      firmwareVersion: input.firmwareVersion,
      ip: input.ip,
      logicalSegment: input.logicalSegment,
    });
  }
}
