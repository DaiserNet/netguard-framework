import type { TestExecution } from '../../domain/test-execution';

export const EXECUTION_REPOSITORY = Symbol('EXECUTION_REPOSITORY');

export interface ExecutionRepository {
  findById(executionId: string): Promise<TestExecution | null>;
  /** Atomically claim ACTIVE -> EXECUTING and create PENDING; conflict rolls back both. */
  reserve(execution: TestExecution): Promise<void>;
  markSent(executionId: string, sentAt: Date): Promise<TestExecution>;
  markError(executionId: string, errorCode: string, updatedAt: Date): Promise<void>;
}
