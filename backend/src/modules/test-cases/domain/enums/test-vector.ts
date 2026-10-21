export enum TestVector {
  CONNECTIVITY = 'CONNECTIVITY',
  RECONNAISSANCE = 'RECONNAISSANCE',
  TLS_AUDIT = 'TLS_AUDIT',
}

export const VALID_TEST_VECTORS = Object.values(TestVector) as readonly TestVector[];
