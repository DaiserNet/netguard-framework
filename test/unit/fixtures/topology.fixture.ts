import type { NodeActivityRepository } from '../../../src/modules/nodes/application/ports/node-activity.repository';
import type { Esp32Node } from '../../../src/modules/nodes/domain/entities/esp32-node';
import { NodeStatus } from '../../../src/modules/nodes/domain/node-status';
import type { SegmentRepository } from '../../../src/modules/topology/application/ports/segment.repository';
import type { AssetRepository } from '../../../src/modules/topology/application/ports/asset.repository';
import type { EdgeRepository } from '../../../src/modules/topology/application/ports/edge.repository';
import type { NetworkSegment, NetworkAsset, TopologyEdge } from '../../../src/modules/topology/domain/logical-topology';
export const segment: NetworkSegment = { id: 'lab', name: 'Laboratory', cidr: '192.0.2.0/24', type: 'LAB' };
export const asset: NetworkAsset = { id: 'server', name: 'Server', type: 'SERVER', ip: '192.0.2.2', segmentId: 'lab' };
export const node: Esp32Node = { nodeId: 'ESP32-01', firmwareVersion: '1', ip: '192.0.2.1', logicalSegment: 'lab',
  status: NodeStatus.EXECUTING, registeredAt: new Date(), createdAt: new Date(), updatedAt: new Date() };
export const edge: TopologyEdge = { id: '9cc09ed0-ed12-4b15-a04a-f2ce7919eb42',
  source: { kind: 'ESP32', id: node.nodeId }, target: { kind: 'ASSET', id: asset.id }, relation: 'AUDITS' };
export function topologyRepositories() {
  const segments: jest.Mocked<SegmentRepository> = { findAll: jest.fn().mockResolvedValue([segment]), findById: jest.fn().mockResolvedValue(segment), create: jest.fn() };
  const assets: jest.Mocked<AssetRepository> = { findAll: jest.fn().mockResolvedValue([asset]), findById: jest.fn().mockResolvedValue(asset), create: jest.fn() };
  const edges: jest.Mocked<EdgeRepository> = { findAll: jest.fn().mockResolvedValue([edge]), findById: jest.fn().mockResolvedValue(edge), create: jest.fn() };
  const nodes: jest.Mocked<Pick<NodeActivityRepository, 'findAll' | 'findById'>> = { findAll: jest.fn().mockResolvedValue([node]), findById: jest.fn().mockResolvedValue(node) };
  return { segments, assets, edges, nodes };
}
