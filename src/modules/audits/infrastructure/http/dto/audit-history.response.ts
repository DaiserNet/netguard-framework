import type { AuditHistoryPage } from '../../../application/ports/audit-history.repository';

export function toAuditHistoryResponse(history: AuditHistoryPage) {
  return { ...history, items: history.items.map(item => ({ ...item, createdAt: item.createdAt.toISOString() })) };
}
export type AuditHistoryResponse = ReturnType<typeof toAuditHistoryResponse>;
