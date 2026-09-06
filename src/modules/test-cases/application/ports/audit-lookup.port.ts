export const AUDIT_LOOKUP_PORT = Symbol('AUDIT_LOOKUP_PORT');

export interface AuditLookupPort {
  existsById(auditId: string): Promise<boolean>;
}
