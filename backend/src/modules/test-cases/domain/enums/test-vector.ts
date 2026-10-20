export enum TestVector {
  CONNECTIVITY = 'CONNECTIVITY',
  RECONNAISSANCE = 'RECONNAISSANCE',
  HID = 'HID',
}

export const VALID_TEST_VECTORS = Object.values(TestVector) as readonly TestVector[];
