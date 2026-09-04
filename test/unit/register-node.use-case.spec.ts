import { RegisterNodeUseCase } from '../../src/modules/nodes/application/register-node.use-case';
import type { NodeRepository } from '../../src/modules/nodes/application/ports/node.repository';
import type { Esp32Node, NodeRegistration } from '../../src/modules/nodes/domain/entities/esp32-node';
import { InvalidNodeRegistrationError } from '../../src/modules/nodes/domain/node-registration';

describe('RegisterNodeUseCase', () => {
  const input: NodeRegistration = {
    nodeId: 'esp32-lab-01', firmwareVersion: '1.0.0', ip: '192.168.10.20', logicalSegment: 'laboratorio',
  };
  const createdAt = new Date('2026-09-04T12:00:00Z');
  const first: Esp32Node = { ...input, createdAt, registeredAt: createdAt, updatedAt: createdAt };
  let repository: jest.Mocked<NodeRepository>;
  let useCase: RegisterNodeUseCase;

  beforeEach(() => {
    repository = { register: jest.fn(), findById: jest.fn() };
    useCase = new RegisterNodeUseCase(repository);
  });

  it('registers a new node and returns the persisted data and server timestamps', async () => {
    repository.register.mockResolvedValue(first);
    await expect(useCase.execute(input)).resolves.toEqual(first);
    expect(repository.register.mock.calls).toEqual([[input]]);
    expect(repository.register.mock.calls).toHaveLength(1);
    expect(repository.findById.mock.calls).toHaveLength(0);
  });

  it('uses the same atomic registration operation on re-registration, with updated metadata', async () => {
    const changed = { ...input, firmwareVersion: '1.1.0', ip: '2001:db8::2', logicalSegment: 'segmento-2' };
    const registeredAt = new Date('2026-09-04T13:00:00Z');
    const second = { ...changed, createdAt, registeredAt, updatedAt: registeredAt };
    repository.register.mockResolvedValueOnce(first).mockResolvedValueOnce(second);

    await expect(useCase.execute(input)).resolves.toEqual(first);
    await expect(useCase.execute(changed)).resolves.toEqual(second);
    expect(repository.register.mock.calls[0]).toEqual([input]);
    expect(repository.register.mock.calls[1]).toEqual([changed]);
    expect(repository.findById.mock.calls).toHaveLength(0);
  });

  it.each([
    { ...input, nodeId: undefined },
    { ...input, firmwareVersion: '' },
    { ...input, ip: '999.1.2.3' },
    { ...input, logicalSegment: '  ' },
    null,
  ])('rejects invalid registration before using the repository: %j', async (invalid) => {
    await expect(useCase.execute(invalid as unknown as NodeRegistration)).rejects.toBeInstanceOf(InvalidNodeRegistrationError);
    expect(repository.register.mock.calls).toHaveLength(0);
    expect(repository.findById.mock.calls).toHaveLength(0);
  });

  it('passes only registration metadata, ignoring caller-supplied persistence fields', async () => {
    repository.register.mockResolvedValue(first);
    await useCase.execute({ ...input, createdAt: new Date(0), registeredAt: new Date(0), status: 'ACTIVE' } as NodeRegistration);
    expect(repository.register.mock.calls).toEqual([[input]]);
  });

  it('propagates repository failure without converting it into a successful registration', async () => {
    const failure = new Error('Repository unavailable');
    repository.register.mockRejectedValue(failure);
    await expect(useCase.execute(input)).rejects.toBe(failure);
    expect(repository.register.mock.calls).toHaveLength(1);
  });
});
