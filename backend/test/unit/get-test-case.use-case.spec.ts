import { GetTestCaseUseCase } from '../../src/modules/test-cases/application/get-test-case.use-case';
import type { TestCaseRepository } from '../../src/modules/test-cases/application/ports/test-case.repository';
import { TestCase } from '../../src/modules/test-cases/domain/entities/test-case';
import { ExpectedResult } from '../../src/modules/test-cases/domain/enums/expected-result';
import { TestVector } from '../../src/modules/test-cases/domain/enums/test-vector';
import { TestCaseNotFoundError } from '../../src/modules/test-cases/domain/errors/test-case.errors';

describe('GetTestCaseUseCase', () => {
  let repository: jest.Mocked<TestCaseRepository>;
  let useCase: GetTestCaseUseCase;

  const sampleTestCase = new TestCase({
    id: '47d79b29-e85d-4f7f-a63e-f1b9b1d9df30',
    auditId: 'AUD-001',
    sourceNodeId: 'ESP32-01',
    targetId: 'TARGET-01',
    protocol: 'TCP',
    port: 443,
    vector: TestVector.CONNECTIVITY,
    expectedResult: ExpectedResult.BLOCKED,
    createdAt: new Date('2026-09-06T10:00:00Z'),
  });

  beforeEach(() => {
    repository = {
      create: jest.fn(),
      findById: jest.fn(),
      findByAuditId: jest.fn(),
    };
    useCase = new GetTestCaseUseCase(repository);
  });

  it('returns test case by id when it exists', async () => {
    repository.findById.mockResolvedValue(sampleTestCase);

    const result = await useCase.execute(sampleTestCase.id);

    expect(result).toBe(sampleTestCase);
    expect(repository.findById.mock.calls).toEqual([[sampleTestCase.id]]);
  });

  it('throws TestCaseNotFoundError when test case does not exist', async () => {
    repository.findById.mockResolvedValue(null);

    await expect(useCase.execute('non-existent-id')).rejects.toBeInstanceOf(TestCaseNotFoundError);
  });

  it.each(['', '  ', null as unknown as string, undefined as unknown as string])(
    'throws TestCaseNotFoundError for invalid id: %p',
    async (invalidId) => {
      await expect(useCase.execute(invalidId)).rejects.toBeInstanceOf(TestCaseNotFoundError);
      expect(repository.findById.mock.calls).toHaveLength(0);
    },
  );
});
