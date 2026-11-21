export type TestVector = 'CONNECTIVITY' | 'RECONNAISSANCE' | 'HID' | 'TLS_AUDIT' | 'TCP_CONNECT' | 'TCP_PORT_CHECK' | 'LIMITED_RECON' | 'DNS_CHECK' | 'TLS_CHECK' | 'PCAP';

export type ExpectedResult = 'ALLOWED' | 'BLOCKED' | 'UNREACHABLE';

export interface CreateTestCaseRequest {
  readonly auditId: string;
  readonly sourceNodeId: string;
  readonly targetId: string;
  readonly protocol: string;
  readonly port: number | null;
  readonly vector: TestVector;
  readonly expectedResult: ExpectedResult;
}

export interface TestCaseResponseDto {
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

export interface TestCase {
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
