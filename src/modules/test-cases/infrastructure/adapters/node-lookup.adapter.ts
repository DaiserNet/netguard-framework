import { Inject, Injectable } from '@nestjs/common';
import { NODE_REPOSITORY, type NodeRepository } from '../../../nodes/application/ports/node.repository';
import type { NodeLookupPort } from '../../application/ports/node-lookup.port';

@Injectable()
export class NodeLookupAdapter implements NodeLookupPort {
  constructor(
    @Inject(NODE_REPOSITORY)
    private readonly nodeRepository: NodeRepository,
  ) {}

  async existsById(nodeId: string): Promise<boolean> {
    const node = await this.nodeRepository.findById(nodeId);
    return node !== null;
  }
}
