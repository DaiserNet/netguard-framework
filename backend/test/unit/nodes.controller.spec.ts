import { BadRequestException } from '@nestjs/common';
import { RegisterNodeUseCase } from '../../src/modules/nodes/application/register-node.use-case';
import type { NodeRepository } from '../../src/modules/nodes/application/ports/node.repository';
import { NodesController } from '../../src/modules/nodes/infrastructure/http/nodes.controller';

describe('NodesController', () => {
  const input = {
    node_id: 'esp32-lab-01', firmware_version: '1.0.0', ip: '192.168.10.20', logical_segment: 'laboratorio',
  };
  let repository: jest.Mocked<NodeRepository>;
  let controller: NodesController;

  beforeEach(() => {
    repository = { register: jest.fn(), findById: jest.fn() };
    controller = new NodesController(new RegisterNodeUseCase(repository));
  });

  it('translates the transport fields and returns server dates as ISO 8601', async () => {
    const now = new Date('2026-09-04T12:00:00Z');
    repository.register.mockResolvedValue({
      nodeId: input.node_id, firmwareVersion: input.firmware_version, ip: input.ip,
      logicalSegment: input.logical_segment, registeredAt: now, createdAt: now, updatedAt: now,
    });
    await expect(controller.register(input)).resolves.toEqual({
      ...input, registered_at: now.toISOString(), created_at: now.toISOString(), updated_at: now.toISOString(),
    });
    expect(repository.register.mock.calls[0]?.[0]).toEqual({
      nodeId: input.node_id, firmwareVersion: input.firmware_version, ip: input.ip, logicalSegment: input.logical_segment,
    });
  });

  it('maps domain validation errors to HTTP 400', async () => {
    await expect(controller.register({ ...input, node_id: '' })).rejects.toMatchObject({ status: 400 });
    await expect(controller.register({ ...input, ip: 'invalid' })).rejects.toBeInstanceOf(BadRequestException);
    expect(repository.register.mock.calls).toHaveLength(0);
  });

  it('lets infrastructure failures reach the standard HTTP exception handler', async () => {
    const failure = new Error('Repository unavailable');
    repository.register.mockRejectedValue(failure);
    await expect(controller.register(input)).rejects.toBe(failure);
  });

  describe('GET /nodes and GET /nodes/:id (HU-005)', () => {
    const now = new Date('2026-09-05T12:00:00.000Z');
    const sampleNode = {
      nodeId: 'esp32-lab-01',
      firmwareVersion: '1.0.0',
      ip: '192.168.10.20',
      logicalSegment: 'laboratorio',
      status: 'ACTIVE' as const,
      lastActivityAt: now,
      errorReason: null,
      registeredAt: now,
      createdAt: now,
      updatedAt: now,
    };

    it('GET /nodes returns all nodes with availability status and last activity', async () => {
      const activityRepo = {
        findAll: jest.fn().mockResolvedValue([sampleNode]),
        findById: jest.fn(),
        updateActivity: jest.fn(),
        updateStatus: jest.fn(),
        findStaleNodes: jest.fn(),
        markInactiveIfStale: jest.fn(),
      };
      const ctrl = new NodesController(new RegisterNodeUseCase(repository), activityRepo);

      const result = await ctrl.list();

      expect(result).toEqual([
        {
          node_id: sampleNode.nodeId,
          firmware_version: sampleNode.firmwareVersion,
          ip: sampleNode.ip,
          logical_segment: sampleNode.logicalSegment,
          status: 'ACTIVE',
          last_activity_at: now.toISOString(),
          error_reason: null,
          registered_at: now.toISOString(),
          created_at: now.toISOString(),
          updated_at: now.toISOString(),
        },
      ]);
    });

    it('GET /nodes/:id returns details of an existing node', async () => {
      const activityRepo = {
        findAll: jest.fn(),
        findById: jest.fn().mockResolvedValue(sampleNode),
        updateActivity: jest.fn(),
        updateStatus: jest.fn(),
        findStaleNodes: jest.fn(),
        markInactiveIfStale: jest.fn(),
      };
      const ctrl = new NodesController(new RegisterNodeUseCase(repository), activityRepo);

      const result = await ctrl.getById('esp32-lab-01');

      expect(result.node_id).toBe('esp32-lab-01');
      expect(result.status).toBe('ACTIVE');
      expect(result.last_activity_at).toBe(now.toISOString());
    });

    it('GET /nodes/:id throws 404 NotFoundException for non-existent node', async () => {
      const activityRepo = {
        findAll: jest.fn(),
        findById: jest.fn().mockResolvedValue(null),
        updateActivity: jest.fn(),
        updateStatus: jest.fn(),
        findStaleNodes: jest.fn(),
        markInactiveIfStale: jest.fn(),
      };
      const ctrl = new NodesController(new RegisterNodeUseCase(repository), activityRepo);

      await expect(ctrl.getById('missing-node')).rejects.toMatchObject({ status: 404 });
    });
  });
});
