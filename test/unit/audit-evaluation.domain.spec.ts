import { evaluateAuditResult } from '../../src/modules/audits/domain/audit-evaluation';

describe('HU-014 evaluation policy', () => {
  it.each([
    ['BLOCKED', 'BLOCKED', true, 'PASS'],
    ['BLOCKED', 'ALLOWED', true, 'FAIL'],
    ['ALLOWED', 'ALLOWED', true, 'PASS'],
    ['ALLOWED', 'BLOCKED', true, 'FAIL'],
    ['UNREACHABLE', 'UNREACHABLE', true, 'PASS'],
    ['BLOCKED', 'UNREACHABLE', true, 'FAIL'],
    ['UNREACHABLE', 'ALLOWED', true, 'FAIL'],
    ['BLOCKED', undefined, true, 'ERROR'],
    ['BLOCKED', 'unknown', true, 'ERROR'],
    [undefined, 'ALLOWED', true, 'ERROR'],
    ['unknown', 'ALLOWED', true, 'ERROR'],
    ['BLOCKED', 'BLOCKED', false, 'ERROR'],
  ])('%p against %p with technical validity %p yields %p', (expected, observed, valid, result) => {
    expect(evaluateAuditResult(expected, observed, valid)).toBe(result);
    expect(evaluateAuditResult(expected, observed, valid)).toBe(result);
  });
});
