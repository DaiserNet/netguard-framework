import { ConfigureTopologyUseCase } from '../../src/modules/topology/application/configure-topology.use-case';
import { DuplicateTopologyError, InvalidTopologyError, TopologyReferenceNotFoundError, TopologyRepositoryError } from '../../src/modules/topology/domain/topology.errors';
import { asset, edge, segment, topologyRepositories } from './fixtures/topology.fixture';
describe('ConfigureTopologyUseCase', () => {
  function setup() { const r = topologyRepositories(); return { ...r, useCase: new ConfigureTopologyUseCase(r.segments, r.assets, r.edges, r.nodes) }; }
  it('persists a declared segment without changing its identifier', async () => {
    const r = setup(); r.segments.create.mockResolvedValue(segment);
    await expect(r.useCase.createSegment(segment)).resolves.toEqual(segment);
    expect(r.segments.create.mock.calls).toEqual([[segment]]);
  });
  it('associates an asset with a verified segment', async () => {
    const r = setup(); r.assets.create.mockResolvedValue(asset);
    await expect(r.useCase.createAsset(asset)).resolves.toEqual(asset);
    expect(r.segments.findById.mock.calls).toEqual([[asset.segmentId]]);
    expect(r.assets.create.mock.calls).toEqual([[asset]]);
  });
  it('rejects a missing asset segment before persisting', async () => {
    const r = setup(); r.segments.findById.mockResolvedValue(null);
    await expect(r.useCase.createAsset(asset)).rejects.toBeInstanceOf(TopologyReferenceNotFoundError);
    expect(r.assets.create.mock.calls).toHaveLength(0);
  });
  it('persists an edge with registered ESP32 source and declared asset target', async () => {
    const r = setup(); r.edges.create.mockResolvedValue(edge);
    await expect(r.useCase.createEdge(edge)).resolves.toEqual(edge);
    expect(r.nodes.findById.mock.calls).toEqual([[edge.source.id]]);
    expect(r.assets.findById.mock.calls).toEqual([[edge.target.id]]);
    const created = r.edges.create.mock.calls[0]?.[0]; expect(created?.id).toMatch(/^[a-f0-9-]{36}$/); expect({ ...created, id: edge.id }).toEqual(edge);
  });
  it.each(['source', 'target'] as const)('rejects a missing edge %s', async side => {
    const r = setup(); if (side === 'source') r.nodes.findById.mockResolvedValue(null); else r.assets.findById.mockResolvedValue(null);
    await expect(r.useCase.createEdge(edge)).rejects.toBeInstanceOf(TopologyReferenceNotFoundError);
    expect(r.edges.create.mock.calls).toHaveLength(0);
  });
  it('accepts declared segment-to-segment links', async () => {
    const r = setup(); await r.useCase.createEdge({ source: { kind: 'SEGMENT', id: 'a' }, target: { kind: 'SEGMENT', id: 'b' }, relation: 'ROUTES' });
    expect(r.segments.findById.mock.calls).toEqual([['a'], ['b']]);
  });
  it('rejects self links', async () => {
    const r = setup(); await expect(r.useCase.createEdge({ ...edge, target: edge.source })).rejects.toBeInstanceOf(InvalidTopologyError);
    expect(r.edges.create.mock.calls).toHaveLength(0);
  });
  it.each([' ', ' x', 'x'.repeat(101)])('rejects malformed identifiers %p', async id => {
    const r = setup(); await expect(r.useCase.createSegment({ ...segment, id })).rejects.toBeInstanceOf(InvalidTopologyError);
    expect(r.segments.create.mock.calls).toHaveLength(0);
  });
  it.each(['bad', '192.0.2.0/33', '2001:db8::/129', '192.0.2.0/24/3'])('rejects invalid CIDR %s', async cidr => {
    await expect(setup().useCase.createSegment({ ...segment, cidr })).rejects.toBeInstanceOf(InvalidTopologyError);
  });
  it('rejects malformed asset IP', async () => {
    await expect(setup().useCase.createAsset({ ...asset, ip: 'hostname' })).rejects.toBeInstanceOf(InvalidTopologyError);
  });
  it('preserves controlled duplicate and concurrent reference errors', async () => {
    const r = setup(); r.segments.create.mockRejectedValue(new DuplicateTopologyError('duplicate'));
    await expect(r.useCase.createSegment(segment)).rejects.toBeInstanceOf(DuplicateTopologyError);
    r.assets.create.mockRejectedValue(new TopologyReferenceNotFoundError('removed'));
    await expect(r.useCase.createAsset(asset)).rejects.toBeInstanceOf(TopologyReferenceNotFoundError);
  });
  it('controls failed writes and failed reference lookups', async () => {
    const r = setup(); r.segments.create.mockRejectedValue(new Error('database secret'));
    await expect(r.useCase.createSegment(segment)).rejects.toEqual(new TopologyRepositoryError());
    r.nodes.findById.mockRejectedValue(new Error('database secret'));
    await expect(r.useCase.createEdge(edge)).rejects.toEqual(new TopologyRepositoryError());
  });
});


