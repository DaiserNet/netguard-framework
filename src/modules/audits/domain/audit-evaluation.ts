import { ExpectedResult, VALID_EXPECTED_RESULTS } from '../../test-cases/domain/enums/expected-result';

export const Evaluation = { PASS: 'PASS', FAIL: 'FAIL', ERROR: 'ERROR' } as const;
export type Evaluation = (typeof Evaluation)[keyof typeof Evaluation];

export function evaluateAuditResult(expected: unknown, observed: unknown, technicallyValid: boolean): Evaluation {
  if (!technicallyValid || !VALID_EXPECTED_RESULTS.includes(expected as ExpectedResult)
    || !VALID_EXPECTED_RESULTS.includes(observed as ExpectedResult)) return Evaluation.ERROR;
  return expected === observed ? Evaluation.PASS : Evaluation.FAIL;
}

export class EvaluationExecutionNotFoundError extends Error {
  constructor() { super('Execution does not exist'); }
}
