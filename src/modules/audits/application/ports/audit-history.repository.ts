import type { Evaluation } from '../../domain/audit-evaluation';
import type { AuditHistoryQuery } from '../queries/audit-history.query';

export const AUDIT_HISTORY_REPOSITORY = Symbol('AUDIT_HISTORY_REPOSITORY');
export interface AuditHistoryItem {
  readonly auditId: string;
  /** Earliest persisted test-case creation in the audit, before applying filters. */
  readonly createdAt: Date;
  readonly nodeIds: string[];
  readonly testCaseCount: number;
  readonly executionCount: number;
  readonly results: Readonly<Record<Evaluation, number>>;
}
export interface AuditHistoryPage {
  readonly items: AuditHistoryItem[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
}
export interface AuditHistoryRepository {
  /** Read-only; AND at audit level, inclusive dates, createdAt DESC then auditId ASC.
   * Summaries cover the whole audit, not only executions matching the filters.
   * Null evaluations are counted as executions but never as ERROR.
   */
  list(query: AuditHistoryQuery): Promise<AuditHistoryPage>;
}
