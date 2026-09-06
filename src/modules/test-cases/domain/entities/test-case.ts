import type { ExpectedResult } from '../enums/expected-result';
import type { TestVector } from '../enums/test-vector';

export interface TestCaseProps {
  readonly id: string;
  readonly auditId: string;
  readonly sourceNodeId: string;
  readonly targetId: string;
  readonly protocol: string;
  readonly port: number | null;
  readonly vector: TestVector;
  readonly expectedResult: ExpectedResult;
  readonly createdAt: Date;
}

export class TestCase implements TestCaseProps {
  readonly id: string;
  readonly auditId: string;
  readonly sourceNodeId: string;
  readonly targetId: string;
  readonly protocol: string;
  readonly port: number | null;
  readonly vector: TestVector;
  readonly expectedResult: ExpectedResult;
  readonly createdAt: Date;

  constructor(props: TestCaseProps) {
    this.id = props.id;
    this.auditId = props.auditId;
    this.sourceNodeId = props.sourceNodeId;
    this.targetId = props.targetId;
    this.protocol = props.protocol;
    this.port = props.port;
    this.vector = props.vector;
    this.expectedResult = props.expectedResult;
    this.createdAt = props.createdAt;
  }
}
