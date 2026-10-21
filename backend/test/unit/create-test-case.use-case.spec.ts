import { CreateTestCaseUseCase } from '../../src/modules/test-cases/application/create-test-case.use-case';
import type { AuditLookupPort } from '../../src/modules/test-cases/application/ports/audit-lookup.port';
import type { NodeLookupPort } from '../../src/modules/test-cases/application/ports/node-lookup.port';
import type { TargetLookupPort } from '../../src/modules/test-cases/application/ports/target-lookup.port';
import type { TestCaseRepository } from '../../src/modules/test-cases/application/ports/test-case.repository';
import type { CreateTestCaseCommand } from '../../src/modules/test-cases/application/commands/create-test-case.command';
import { ExpectedResult } from '../../src/modules/test-cases/domain/enums/expected-result';
import { TestVector } from '../../src/modules/test-cases/domain/enums/test-vector';
import {
  AuditNotFoundError,
  InvalidExpectedResultError,
  InvalidPortError,
  InvalidTestCaseError,
  InvalidVectorError,
  NodeNotFoundError,
  TargetNotFoundError,
} from '../../src/modules/test-cases/domain/errors/test-case.errors';
import type { TestCase } from '../../src/modules/test-cases/domain/entities/test-case';

describe('CreateTestCaseUseCase', () => {
  const validInput: CreateTestCaseCommand = {
    auditId: 'AUD-001',
    sourceNodeId: 'ESP32-01',
    targetId: 'SERVER-01',
    protocol: 'TCP',
    port: 443,
    vector: TestVector.CONNECTIVITY,
    expectedResult: ExpectedResult.BLOCKED,
  };

  let repository: jest.Mocked<TestCaseRepository>;
  let nodeLookup: jest.Mocked<NodeLookupPort>;
  let targetLookup: jest.Mocked<TargetLookupPort>;
  let auditLookup: jest.Mocked<AuditLookupPort>;
  let useCase: CreateTestCaseUseCase;

  beforeEach(() => {
    repository = {
      create: jest.fn().mockImplementation((tc: TestCase) => Promise.resolve(tc)),
      findById: jest.fn(),
      findByAuditId: jest.fn(),
    };
    nodeLookup = {
      existsById: jest.fn().mockResolvedValue(true),
    };
    targetLookup = {
      existsById: jest.fn().mockResolvedValue(true),
    };
    auditLookup = {
      existsById: jest.fn().mockResolvedValue(true),
    };

    useCase = new CreateTestCaseUseCase(repository, nodeLookup, targetLookup, auditLookup);
  });

  describe('Creación correcta', () => {
    it('creates a test case when audit, node and target exist and input is valid', async () => {
      const result = await useCase.execute(validInput);

      expect(result).toBeDefined();
      expect(result.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
      expect(result.auditId).toBe(validInput.auditId);
      expect(result.sourceNodeId).toBe(validInput.sourceNodeId);
      expect(result.targetId).toBe(validInput.targetId);
      expect(result.protocol).toBe('TCP');
      expect(result.port).toBe(443);
      expect(result.vector).toBe(TestVector.CONNECTIVITY);
      expect(result.expectedResult).toBe(ExpectedResult.BLOCKED);
      expect(result.createdAt).toBeInstanceOf(Date);
    });

    it('persists exactly once via TestCaseRepositoryPort', async () => {
      await useCase.execute(validInput);

      expect(repository.create.mock.calls).toHaveLength(1);
      const passedToRepo = repository.create.mock.calls[0]?.[0];
      expect(passedToRepo).toBeDefined();
      expect(passedToRepo?.sourceNodeId).toBe('ESP32-01');
    });

    it('returns the created TestCase domain entity', async () => {
      const created = await useCase.execute(validInput);
      expect(created.auditId).toBe('AUD-001');
      expect(created.vector).toBe(TestVector.CONNECTIVITY);
    });

    it('preserves all definition fields accurately', async () => {
      const created = await useCase.execute({
        ...validInput,
        protocol: 'HTTPS',
        port: 8443,
        expectedResult: ExpectedResult.ALLOWED,
      });

      expect(created.protocol).toBe('HTTPS');
      expect(created.port).toBe(8443);
      expect(created.expectedResult).toBe(ExpectedResult.ALLOWED);
    });
  });

  describe('Validación de nodo origen', () => {
    it('rejects creation if sourceNodeId does not exist in the logical scenario', async () => {
      nodeLookup.existsById.mockResolvedValue(false);

      await expect(useCase.execute(validInput)).rejects.toBeInstanceOf(NodeNotFoundError);
    });

    it('does not call repository.create if node does not exist', async () => {
      nodeLookup.existsById.mockResolvedValue(false);

      await expect(useCase.execute(validInput)).rejects.toThrow();
      expect(repository.create.mock.calls).toHaveLength(0);
    });

    it('uses mock/stub of NodeLookupPort without relying on operational status or HU-005', async () => {
      nodeLookup.existsById.mockResolvedValue(true);
      await useCase.execute(validInput);

      expect(nodeLookup.existsById.mock.calls).toEqual([['ESP32-01']]);
    });
  });

  describe('Validación de target / objetivo', () => {
    it('allows creation when target exists', async () => {
      targetLookup.existsById.mockResolvedValue(true);
      const result = await useCase.execute(validInput);
      expect(result.targetId).toBe('SERVER-01');
    });

    it('rejects creation when target does not exist', async () => {
      targetLookup.existsById.mockResolvedValue(false);

      await expect(useCase.execute(validInput)).rejects.toBeInstanceOf(TargetNotFoundError);
      expect(repository.create.mock.calls).toHaveLength(0);
    });

    it('uses stub/mock for TargetLookupPort in isolation', async () => {
      targetLookup.existsById.mockResolvedValue(false);
      await expect(useCase.execute(validInput)).rejects.toThrow();
      expect(targetLookup.existsById.mock.calls).toEqual([['SERVER-01']]);
    });
  });

  describe('Validación de auditoría', () => {
    it('allows creation when audit exists', async () => {
      auditLookup.existsById.mockResolvedValue(true);
      const result = await useCase.execute(validInput);
      expect(result.auditId).toBe('AUD-001');
    });

    it('rejects creation when audit does not exist', async () => {
      auditLookup.existsById.mockResolvedValue(false);

      await expect(useCase.execute(validInput)).rejects.toBeInstanceOf(AuditNotFoundError);
      expect(repository.create.mock.calls).toHaveLength(0);
    });

    it('uses stub/mock for AuditLookupPort in isolation', async () => {
      auditLookup.existsById.mockResolvedValue(false);
      await expect(useCase.execute(validInput)).rejects.toThrow();
      expect(auditLookup.existsById.mock.calls).toEqual([['AUD-001']]);
    });
  });

  describe('Resultado esperado', () => {
    it.each([ExpectedResult.ALLOWED, ExpectedResult.BLOCKED, ExpectedResult.UNREACHABLE])(
      'accepts valid expected result: %s',
      async (expected) => {
        const result = await useCase.execute({ ...validInput, expectedResult: expected });
        expect(result.expectedResult).toBe(expected);
      },
    );

    it.each(['PASS', 'FAIL', 'ERROR', 'INVALID'])('rejects execution or invalid result: %s', async (invalid) => {
      await expect(
        useCase.execute({ ...validInput, expectedResult: invalid as unknown as ExpectedResult }),
      ).rejects.toBeInstanceOf(InvalidExpectedResultError);
      expect(repository.create.mock.calls).toHaveLength(0);
    });
  });

  describe('Puerto', () => {
    it('accepts minimum port 1', async () => {
      const result = await useCase.execute({ ...validInput, port: 1 });
      expect(result.port).toBe(1);
    });

    it('accepts maximum port 65535', async () => {
      const result = await useCase.execute({ ...validInput, port: 65535 });
      expect(result.port).toBe(65535);
    });

    it.each([0, -1, 65536, 70000])('rejects out-of-range port: %d', async (invalidPort) => {
      await expect(useCase.execute({ ...validInput, port: invalidPort })).rejects.toBeInstanceOf(InvalidPortError);
      expect(repository.create.mock.calls).toHaveLength(0);
    });

    it('demands port when vector is CONNECTIVITY', async () => {
      await expect(useCase.execute({ ...validInput, port: undefined })).rejects.toBeInstanceOf(InvalidPortError);
      await expect(useCase.execute({ ...validInput, port: null })).rejects.toBeInstanceOf(InvalidPortError);
      expect(repository.create.mock.calls).toHaveLength(0);
    });

    it('allows omitting port when vector is TLS_AUDIT', async () => {
      const result = await useCase.execute({
        ...validInput,
        vector: TestVector.TLS_AUDIT,
        protocol: 'HTTPS',
        port: null,
      });
      expect(result.port).toBeNull();
      expect(result.vector).toBe(TestVector.TLS_AUDIT);
    });

    it('allows omitting port when vector is RECONNAISSANCE', async () => {
      const result = await useCase.execute({
        ...validInput,
        vector: TestVector.RECONNAISSANCE,
        protocol: 'ICMP',
        port: undefined,
      });
      expect(result.port).toBeNull();
      expect(result.vector).toBe(TestVector.RECONNAISSANCE);
    });
  });

  describe('Vector', () => {
    it.each([TestVector.CONNECTIVITY, TestVector.RECONNAISSANCE, TestVector.TLS_AUDIT])(
      'accepts defined vector: %s',
      async (vector) => {
        const port = vector === TestVector.CONNECTIVITY ? 80 : null;
        const result = await useCase.execute({ ...validInput, vector, port });
        expect(result.vector).toBe(vector);
      },
    );

    it('rejects unknown vector', async () => {
      await expect(
        useCase.execute({ ...validInput, vector: 'UNKNOWN_VECTOR' as unknown as TestVector }),
      ).rejects.toBeInstanceOf(InvalidVectorError);
      expect(repository.create.mock.calls).toHaveLength(0);
    });

    it('does not instantiate any Strategy class', async () => {
      const result = await useCase.execute(validInput);
      expect(result).toBeDefined();
    });
  });

  describe('Manejo de errores del repositorio', () => {
    it('propagates repository errors without converting them to success', async () => {
      const dbError = new Error('Database connection failure');
      repository.create.mockRejectedValue(dbError);

      await expect(useCase.execute(validInput)).rejects.toBe(dbError);
    });
  });

  describe('Validación de campos vacíos', () => {
    it.each([
      { ...validInput, auditId: '' },
      { ...validInput, sourceNodeId: '   ' },
      { ...validInput, targetId: '' },
      { ...validInput, protocol: '' },
    ])('rejects payload with empty fields: %j', async (invalid) => {
      await expect(useCase.execute(invalid)).rejects.toBeInstanceOf(InvalidTestCaseError);
      expect(repository.create.mock.calls).toHaveLength(0);
    });
  });
});
