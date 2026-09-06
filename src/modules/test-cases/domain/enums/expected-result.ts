export enum ExpectedResult {
  ALLOWED = 'ALLOWED',
  BLOCKED = 'BLOCKED',
  UNREACHABLE = 'UNREACHABLE',
}

export const VALID_EXPECTED_RESULTS = Object.values(ExpectedResult) as readonly ExpectedResult[];
