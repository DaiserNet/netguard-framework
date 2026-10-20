import type { AuditLog } from '../../domain/entities/audit-log';

export const AUDIT_LOG_REPOSITORY = Symbol('AUDIT_LOG_REPOSITORY');

export interface AuditLogRepository {
  /** Append only. Duplicate IDs are rejected; never overwrite previous evidence. */
  append(log: AuditLog): Promise<void>;
}
