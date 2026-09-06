export const ExecutionStatus = {
  PENDING: 'PENDING',
  SENT: 'SENT',
  RECEIVED: 'RECEIVED',
  RUNNING: 'RUNNING',
  COMPLETED: 'COMPLETED',
  ERROR: 'ERROR',
} as const;

export type ExecutionStatus = (typeof ExecutionStatus)[keyof typeof ExecutionStatus];

export interface TestExecution {
  readonly executionId: string;
  readonly testCaseId: string;
  readonly nodeId: string;
  readonly status: ExecutionStatus;
  readonly createdAt: Date;
  readonly sentAt: Date | null;
  readonly updatedAt: Date;
  readonly errorCode: string | null;
}

export class ExecutionConflictError extends Error {}
export class ExecutionDispatchError extends Error {
  constructor(readonly executionId: string) {
    super('Command delivery could not be confirmed; execution requires reconciliation');
  }
}
