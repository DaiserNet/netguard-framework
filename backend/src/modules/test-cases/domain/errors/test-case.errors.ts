export abstract class TestCaseDomainError extends Error {
  constructor(message: string) {
    super(message);
    this.name = this.constructor.name;
  }
}

export class InvalidTestCaseError extends TestCaseDomainError {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidTestCaseError';
  }
}

export class InvalidPortError extends InvalidTestCaseError {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidPortError';
  }
}

export class InvalidVectorError extends InvalidTestCaseError {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidVectorError';
  }
}

export class InvalidExpectedResultError extends InvalidTestCaseError {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidExpectedResultError';
  }
}

export abstract class TestCaseApplicationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = this.constructor.name;
  }
}

export class NodeNotFoundError extends TestCaseApplicationError {
  constructor(nodeId: string) {
    super(`Source node '${nodeId}' is not registered in the logical scenario`);
    this.name = 'NodeNotFoundError';
  }
}

export class TargetNotFoundError extends TestCaseApplicationError {
  constructor(targetId: string) {
    super(`Target '${targetId}' is not registered in the logical scenario`);
    this.name = 'TargetNotFoundError';
  }
}

export class AuditNotFoundError extends TestCaseApplicationError {
  constructor(auditId: string) {
    super(`Audit '${auditId}' does not exist`);
    this.name = 'AuditNotFoundError';
  }
}

export class TestCaseNotFoundError extends TestCaseApplicationError {
  constructor(id: string) {
    super(`Test case with ID '${id}' was not found`);
    this.name = 'TestCaseNotFoundError';
  }
}
