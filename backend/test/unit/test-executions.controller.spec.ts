import { BadRequestException, ConflictException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { TestExecutionsController } from '../../src/modules/test-cases/infrastructure/http/test-executions.controller';
import { ExecuteTestCaseDto } from '../../src/modules/test-cases/infrastructure/http/dto/execute-test-case.dto';
import type { ExecuteTestCaseUseCase } from '../../src/modules/test-cases/application/execute-test-case.use-case';
import { ExecutionConflictError, ExecutionDispatchError } from '../../src/modules/test-cases/domain/test-execution';
import { InvalidVectorError, NodeNotFoundError, TestCaseNotFoundError } from '../../src/modules/test-cases/domain/errors/test-case.errors';

describe('TestExecutionsController', () => {
  const execute = jest.fn();
  const controller = new TestExecutionsController({ execute } as unknown as ExecuteTestCaseUseCase);
  it('maps selected node and serializes timestamps without persistence metadata', async () => {
    const now = new Date('2026-09-06T12:00:00Z');
    execute.mockResolvedValue({
      executionId: 'execution', testCaseId: 'case', nodeId: 'ESP32-01',
      status: 'SENT', createdAt: now, sentAt: now, updatedAt: now, errorCode: null,
    });
    expect(await controller.execute('case', { nodeId: 'ESP32-01' })).toEqual({
      executionId: 'execution', testCaseId: 'case', nodeId: 'ESP32-01',
      status: 'SENT', createdAt: now.toISOString(), sentAt: now.toISOString(),
    });
    expect(execute).toHaveBeenCalledWith('case', 'ESP32-01');
  });

  it.each([
    [new TestCaseNotFoundError('case'), NotFoundException],
    [new NodeNotFoundError('node'), NotFoundException],
    [new ExecutionConflictError('busy'), ConflictException],
    [new InvalidVectorError('unsupported'), BadRequestException],
    [new ExecutionDispatchError('execution'), ServiceUnavailableException],
  ])('maps %s to its HTTP error', async (error, expected) => {
    execute.mockRejectedValue(error);
    await expect(controller.execute('case', {})).rejects.toBeInstanceOf(expected);
  });

  it.each([null, '', ' ', 'node/other', 'node+', 12])('rejects invalid nodeId %s', async (nodeId) => {
    expect(await validate(plainToInstance(ExecuteTestCaseDto, { nodeId }))).not.toHaveLength(0);
  });

  it('allows an omitted nodeId to use the persisted source', async () => {
    expect(await validate(plainToInstance(ExecuteTestCaseDto, {}))).toHaveLength(0);
  });
});
