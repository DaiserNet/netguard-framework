import { BadRequestException, ConflictException, InternalServerErrorException, NotFoundException } from '@nestjs/common';
import { GetTopologyUseCase } from '../../src/modules/topology/application/get-topology.use-case';
import { ConfigureTopologyUseCase } from '../../src/modules/topology/application/configure-topology.use-case';
import { TopologyController } from '../../src/modules/topology/infrastructure/http/topology.controller';
import { DuplicateTopologyError, InvalidTopologyError, TopologyReferenceNotFoundError, TopologyRepositoryError } from '../../src/modules/topology/domain/topology.errors';
import { segment, topologyRepositories } from './fixtures/topology.fixture';
describe('TopologyController', () => {
  function setup() {
    const r = topologyRepositories();
    const get = new GetTopologyUseCase(r.segments, r.assets, r.edges, r.nodes);
    const configure = new ConfigureTopologyUseCase(r.segments, r.assets, r.edges, r.nodes);
    return { get, configure, controller: new TopologyController(get, configure) };
  }
  it('delegates the query and returns a neutral DTO', async () => {
    const r = setup(); const execute = jest.spyOn(r.get, 'execute').mockResolvedValue({ nodes: [], edges: [] });
    await expect(r.controller.get()).resolves.toEqual({ nodes: [], edges: [] }); expect(execute).toHaveBeenCalledTimes(1);
  });
  it('maps omitted optional fields to null at the HTTP boundary', async () => {
    const r = setup(); const create = jest.spyOn(r.configure, 'createSegment').mockResolvedValue(segment);
    await r.controller.createSegment({ id: 'lab', name: 'Laboratory' });
    expect(create).toHaveBeenCalledWith({ id: 'lab', name: 'Laboratory', cidr: null, type: null });
  });
  it.each([
    [new InvalidTopologyError('invalid'), BadRequestException],
    [new TopologyReferenceNotFoundError('missing'), NotFoundException],
    [new DuplicateTopologyError('duplicate'), ConflictException],
    [new TopologyRepositoryError(), InternalServerErrorException],
  ])('translates a controlled error %p into HTTP', async (error, expected) => {
    const r = setup(); jest.spyOn(r.configure, 'createSegment').mockRejectedValue(error);
    await expect(r.controller.createSegment(segment)).rejects.toBeInstanceOf(expected);
  });
  it('does not expose repository details in query errors', async () => {
    const r = setup(); jest.spyOn(r.get, 'execute').mockRejectedValue(new Error('secret database URL'));
    await expect(r.controller.get()).rejects.toEqual(new InternalServerErrorException('Topology operation failed'));
  });
});
