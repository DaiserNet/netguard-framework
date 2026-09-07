import { GetTopologyUseCase } from '../../src/modules/topology/application/get-topology.use-case';
import { TopologyRepositoryError } from '../../src/modules/topology/domain/topology.errors';
import { NodeStatus } from '../../src/modules/nodes/domain/node-status';
import { node, topologyRepositories } from './fixtures/topology.fixture';

describe('GetTopologyUseCase', () => {
  function setup() { const r = topologyRepositories(); return { ...r, useCase: new GetTopologyUseCase(r.segments, r.assets, r.edges, r.nodes) }; }
  it('aggregates configured segments, assets, ESP32 and directed edges with consistent IDs', async () => {
    const { useCase } = setup();
    const result = await useCase.execute();
    expect(result.nodes).toEqual([
      { id: 'SEGMENT:lab', resourceId: 'lab', kind: 'SEGMENT', label: 'Laboratory', type: 'LAB', segmentId: 'SEGMENT:lab', status: null, cidr: '192.0.2.0/24' },
      { id: 'ASSET:server', resourceId: 'server', kind: 'ASSET', label: 'Server', type: 'SERVER', segmentId: 'SEGMENT:lab', status: null, ip: '192.0.2.2' },
      { id: 'ESP32:ESP32-01', resourceId: 'ESP32-01', kind: 'ESP32', label: 'ESP32-01', type: 'ESP32', segmentId: 'SEGMENT:lab', logicalSegment: 'lab', status: 'EXECUTING', ip: '192.0.2.1' },
    ]);
    expect(result.edges).toEqual([{ id: '9cc09ed0-ed12-4b15-a04a-f2ce7919eb42', source: 'ESP32:ESP32-01', target: 'ASSET:server', relation: 'AUDITS' }]);
  });
  it.each(Object.values(NodeStatus))('reuses current HU-005 state %s', async status => {
    const { nodes, useCase } = setup();
    nodes.findAll.mockResolvedValue([{ ...node, status }]);
    expect((await useCase.execute()).nodes.find(n => n.kind === 'ESP32')?.status).toBe(status);
  });
  it('does not infer ACTIVE for a legacy record without explicit state', async () => {
    const { nodes, useCase } = setup(); nodes.findAll.mockResolvedValue([{ ...node, status: undefined }]);
    expect((await useCase.execute()).nodes.find(n => n.kind === 'ESP32')?.status).toBeNull();
  });
  it('keeps an unconfigured logicalSegment without inventing a segment or inferred edge', async () => {
    const { nodes, edges, useCase } = setup(); nodes.findAll.mockResolvedValue([{ ...node, logicalSegment: 'undeclared' }]); edges.findAll.mockResolvedValue([]);
    const result = await useCase.execute();
    expect(result.nodes.find(n => n.kind === 'ESP32')).toMatchObject({ segmentId: null, logicalSegment: 'undeclared' });
    expect(result.nodes).toHaveLength(3); expect(result.edges).toEqual([]);
  });
  it('resolves existing audit origin, source segment and asset or segment target by original identifiers', async () => {
    const result = await setup().useCase.execute();
    const audit = { sourceNodeId: node.nodeId, targetId: 'server' };
    const source = result.nodes.find(n => n.kind === 'ESP32' && n.resourceId === audit.sourceNodeId);
    expect(source?.id).toBe('ESP32:ESP32-01');
    expect(result.nodes.find(n => n.id === source?.segmentId)?.resourceId).toBe('lab');
    expect(result.nodes.find(n => n.kind === 'ASSET' && n.resourceId === audit.targetId)?.id).toBe('ASSET:server');
    expect(result.nodes.find(n => n.kind === 'SEGMENT' && n.resourceId === 'lab')?.id).toBe('SEGMENT:lab');
  });
  it('separates equal raw identifiers of different resource kinds', async () => {
    const { assets, useCase } = setup(); assets.findAll.mockResolvedValue([{ id: 'lab', name: 'Host', type: 'SERVER', ip: null, segmentId: 'lab' }]);
    const ids = (await useCase.execute()).nodes.map(n => n.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it.each(['segments', 'assets', 'edges', 'nodes'] as const)('controls a failure of %s without exposing persistence details', async key => {
    const setupResult = setup(); setupResult[key].findAll.mockRejectedValue(new Error('sensitive connection details'));
    await expect(setupResult.useCase.execute()).rejects.toEqual(new TopologyRepositoryError());
  });
  it('returns an empty topology for an empty scenario', async () => {
    const r = setup(); r.segments.findAll.mockResolvedValue([]); r.assets.findAll.mockResolvedValue([]); r.edges.findAll.mockResolvedValue([]); r.nodes.findAll.mockResolvedValue([]);
    await expect(r.useCase.execute()).resolves.toEqual({ nodes: [], edges: [] });
  });
});
