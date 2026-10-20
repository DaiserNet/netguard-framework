import { TestCaseNotFoundError } from '../domain/errors/test-case.errors';
import type { TestCase } from '../domain/entities/test-case';
import type { TestCaseRepository } from './ports/test-case.repository';

export class GetTestCaseUseCase {
  constructor(private readonly repository: TestCaseRepository) {}

  async execute(id: string): Promise<TestCase> {
    if (!id || typeof id !== 'string' || id.trim().length === 0) {
      throw new TestCaseNotFoundError(String(id));
    }
    const testCase = await this.repository.findById(id.trim());
    if (!testCase) {
      throw new TestCaseNotFoundError(id);
    }
    return testCase;
  }
}
