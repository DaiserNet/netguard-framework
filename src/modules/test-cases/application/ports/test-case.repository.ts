import type { TestCase } from '../../domain/entities/test-case';

export const TEST_CASE_REPOSITORY = Symbol('TEST_CASE_REPOSITORY');

export interface TestCaseRepository {
  create(testCase: TestCase): Promise<TestCase>;
  findById(id: string): Promise<TestCase | null>;
  findByAuditId(auditId: string): Promise<TestCase[]>;
}
