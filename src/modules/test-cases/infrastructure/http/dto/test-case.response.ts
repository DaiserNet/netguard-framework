import type { TestCase } from '../../../domain/entities/test-case';
import type { ExpectedResult } from '../../../domain/enums/expected-result';
import type { TestVector } from '../../../domain/enums/test-vector';

export interface TestCaseResponse {
  readonly id: string;
  readonly auditId: string;
  readonly sourceNodeId: string;
  readonly targetId: string;
  readonly protocol: string;
  readonly port: number | null;
  readonly vector: TestVector;
  readonly expectedResult: ExpectedResult;
  readonly createdAt: string;
}

export function toTestCaseResponse(testCase: TestCase): TestCaseResponse {
  return {
    id: testCase.id,
    auditId: testCase.auditId,
    sourceNodeId: testCase.sourceNodeId,
    targetId: testCase.targetId,
    protocol: testCase.protocol,
    port: testCase.port,
    vector: testCase.vector,
    expectedResult: testCase.expectedResult,
    createdAt: testCase.createdAt.toISOString(),
  };
}
