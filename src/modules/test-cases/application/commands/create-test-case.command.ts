import type { ExpectedResult } from '../../domain/enums/expected-result';
import type { TestVector } from '../../domain/enums/test-vector';

export interface CreateTestCaseCommand {
  readonly auditId: string;
  readonly sourceNodeId: string;
  readonly targetId: string;
  readonly protocol: string;
  readonly port?: number | null;
  readonly vector: TestVector;
  readonly expectedResult: ExpectedResult;
}
