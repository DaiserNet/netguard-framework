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
});
