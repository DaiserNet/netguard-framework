import { BadRequestException, NotFoundException } from '@nestjs/common';
import { CreateTestCaseUseCase } from '../../src/modules/test-cases/application/create-test-case.use-case';
import { GetTestCaseUseCase } from '../../src/modules/test-cases/application/get-test-case.use-case';
import type { TestCaseRepository } from '../../src/modules/test-cases/application/ports/test-case.repository';
import { TestCase } from '../../src/modules/test-cases/domain/entities/test-case';
import { ExpectedResult } from '../../src/modules/test-cases/domain/enums/expected-result';
import { TestVector } from '../../src/modules/test-cases/domain/enums/test-vector';
import {
  AuditNotFoundError,
  InvalidPortError,
  InvalidTestCaseError,
  NodeNotFoundError,
  TargetNotFoundError,
  TestCaseNotFoundError,
} from '../../src/modules/test-cases/domain/errors/test-case.errors';
import { CreateTestCaseDto } from '../../src/modules/test-cases/infrastructure/http/dto/create-test-case.dto';
import { TestCasesController } from '../../src/modules/test-cases/infrastructure/http/test-cases.controller';

describe('TestCasesController', () => {
  const now = new Date('2026-09-06T10:00:00Z');
  const sampleTestCase = new TestCase({
    id: '47d79b29-e85d-4f7f-a63e-f1b9b1d9df30',
    auditId: 'AUD-001',
    sourceNodeId: 'ESP32-01',
    targetId: 'TARGET-01',
    protocol: 'TCP',
    port: 443,
    vector: TestVector.CONNECTIVITY,
    expectedResult: ExpectedResult.BLOCKED,
    createdAt: now,
  });

  let createUseCase: jest.Mocked<CreateTestCaseUseCase>;
  let getUseCase: jest.Mocked<GetTestCaseUseCase>;
  let repository: jest.Mocked<TestCaseRepository>;
  let controller: TestCasesController;

  beforeEach(() => {
    createUseCase = {
      execute: jest.fn(),
    } as unknown as jest.Mocked<CreateTestCaseUseCase>;

    getUseCase = {
      execute: jest.fn(),
    } as unknown as jest.Mocked<GetTestCaseUseCase>;

    repository = {
      create: jest.fn(),
      findById: jest.fn(),
      findByAuditId: jest.fn(),
    };

    controller = new TestCasesController(createUseCase, getUseCase, repository);
  });

  describe('POST /test-cases', () => {
    it('translates DTO, invokes use case and returns response with ISO 8601 date', async () => {
      createUseCase.execute.mockResolvedValue(sampleTestCase);

      const dto = new CreateTestCaseDto();
      dto.auditId = 'AUD-001';
      dto.sourceNodeId = 'ESP32-01';
      dto.targetId = 'TARGET-01';
      dto.protocol = 'TCP';
      dto.port = 443;
      dto.vector = TestVector.CONNECTIVITY;
      dto.expectedResult = ExpectedResult.BLOCKED;

      const response = await controller.create(dto);

      expect(response).toEqual({
        id: sampleTestCase.id,
        auditId: 'AUD-001',
        sourceNodeId: 'ESP32-01',
        targetId: 'TARGET-01',
        protocol: 'TCP',
        port: 443,
        vector: TestVector.CONNECTIVITY,
        expectedResult: ExpectedResult.BLOCKED,
        createdAt: now.toISOString(),
      });
      expect(createUseCase.execute.mock.calls[0]?.[0]).toEqual(dto.toCommand());
    });

    it('maps domain validation errors to HTTP 400 Bad Request', async () => {
      createUseCase.execute.mockRejectedValue(new InvalidPortError('Port out of range'));

      const dto = new CreateTestCaseDto();
      dto.auditId = 'AUD-001';
      dto.sourceNodeId = 'ESP32-01';
      dto.targetId = 'TARGET-01';
      dto.protocol = 'TCP';
      dto.port = 0;
      dto.vector = TestVector.CONNECTIVITY;
      dto.expectedResult = ExpectedResult.BLOCKED;

      await expect(controller.create(dto)).rejects.toBeInstanceOf(BadRequestException);
    });

    it('maps generic InvalidTestCaseError to HTTP 400 Bad Request', async () => {
      createUseCase.execute.mockRejectedValue(new InvalidTestCaseError('Invalid input'));

      const dto = new CreateTestCaseDto();
      await expect(controller.create(dto)).rejects.toBeInstanceOf(BadRequestException);
    });

    it('maps NodeNotFoundError to HTTP 404 Not Found', async () => {
      createUseCase.execute.mockRejectedValue(new NodeNotFoundError('ESP32-99'));

      const dto = new CreateTestCaseDto();
      await expect(controller.create(dto)).rejects.toBeInstanceOf(NotFoundException);
    });

    it('maps TargetNotFoundError to HTTP 404 Not Found', async () => {
      createUseCase.execute.mockRejectedValue(new TargetNotFoundError('TARGET-99'));

      const dto = new CreateTestCaseDto();
      await expect(controller.create(dto)).rejects.toBeInstanceOf(NotFoundException);
    });

    it('maps AuditNotFoundError to HTTP 404 Not Found', async () => {
      createUseCase.execute.mockRejectedValue(new AuditNotFoundError('AUD-99'));

      const dto = new CreateTestCaseDto();
      await expect(controller.create(dto)).rejects.toBeInstanceOf(NotFoundException);
    });

    it('propagates unexpected infrastructure errors to standard exception handler', async () => {
      const dbError = new Error('Database down');
      createUseCase.execute.mockRejectedValue(dbError);

      const dto = new CreateTestCaseDto();
      await expect(controller.create(dto)).rejects.toBe(dbError);
    });
  });

  describe('GET /test-cases/:id', () => {
    it('returns test case response by id', async () => {
      getUseCase.execute.mockResolvedValue(sampleTestCase);

      const response = await controller.findById(sampleTestCase.id);

      expect(response.id).toBe(sampleTestCase.id);
      expect(response.createdAt).toBe(now.toISOString());
    });

    it('maps TestCaseNotFoundError to HTTP 404 Not Found', async () => {
      getUseCase.execute.mockRejectedValue(new TestCaseNotFoundError('non-existent'));

      await expect(controller.findById('non-existent')).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('GET /test-cases?auditId=...', () => {
    it('returns test cases associated with an audit', async () => {
      repository.findByAuditId.mockResolvedValue([sampleTestCase]);

      const response = await controller.list('AUD-001');

      expect(response).toHaveLength(1);
      expect(response[0]?.auditId).toBe('AUD-001');
      expect(repository.findByAuditId.mock.calls).toEqual([['AUD-001']]);
    });

    it('returns empty array when auditId query is not provided', async () => {
      const response = await controller.list(undefined);

      expect(response).toEqual([]);
      expect(repository.findByAuditId.mock.calls).toHaveLength(0);
    });
  });
});
