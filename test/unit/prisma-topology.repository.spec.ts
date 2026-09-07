import { Prisma } from '../../src/generated/prisma/client';
import type { PrismaService } from '../../src/shared/infrastructure/persistence/prisma.service';
import { PrismaEdgeRepository } from '../../src/modules/topology/infrastructure/persistence/prisma-edge.repository';
import { PrismaAssetRepository } from '../../src/modules/topology/infrastructure/persistence/prisma-asset.repository';
import { topologyWrite } from '../../src/modules/topology/infrastructure/persistence/topology-persistence-error';
import { DuplicateTopologyError, InvalidTopologyError, TopologyReferenceNotFoundError, TopologyRepositoryError } from '../../src/modules/topology/domain/topology.errors';
import { asset, edge } from './fixtures/topology.fixture';
describe('Prisma topology adapters', () => {
  const row = { id: edge.id, relation: edge.relation, sourceSegmentId: null, sourceAssetId: null, sourceNodeId: edge.source.id,
    targetSegmentId: null, targetAssetId: edge.target.id, targetNodeId: null };
  it('maps heterogeneous endpoints to actual foreign keys and back', async () => {
    const create = jest.fn().mockResolvedValue(row); const findMany = jest.fn().mockResolvedValue([row]);
    const repository = new PrismaEdgeRepository({ topologyEdge: { create, findMany } } as unknown as PrismaService);
    await expect(repository.create(edge)).resolves.toEqual(edge);
    expect(create).toHaveBeenCalledWith({ data: row });
    await expect(repository.findAll()).resolves.toEqual([edge]);
  });
  it('persists the declared asset segment foreign key', async () => {
    const create = jest.fn().mockResolvedValue(asset);
    await expect(new PrismaAssetRepository({ networkAsset: { create } } as unknown as PrismaService).create(asset)).resolves.toEqual(asset);
    expect(create).toHaveBeenCalledWith({ data: asset });
  });
  it.each([
    ['P2002', DuplicateTopologyError], ['P2003', TopologyReferenceNotFoundError], ['P2004', InvalidTopologyError], ['P2023', InvalidTopologyError], ['P1001', TopologyRepositoryError],
  ])('maps Prisma %s without leaking its message', async (code, expected) => {
    const failure = new Prisma.PrismaClientKnownRequestError('private database details', { code, clientVersion: '7' });
    await expect(topologyWrite(() => Promise.reject(failure))).rejects.toBeInstanceOf(expected);
  });
});

