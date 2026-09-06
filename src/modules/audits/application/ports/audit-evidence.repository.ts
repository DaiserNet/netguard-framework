import type { AuditRecord } from '../../domain/audit-evidence';
export const AUDIT_EVIDENCE_REPOSITORY = Symbol('AUDIT_EVIDENCE_REPOSITORY');
export interface AuditEvidenceRepository {
  findByAuditId(auditId: string): Promise<AuditRecord | null>;
}

