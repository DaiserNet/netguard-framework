import type { AuditHistoryRepository, AuditHistoryPage } from './ports/audit-history.repository';
import { parseAuditHistoryQuery, type AuditHistoryInput } from './queries/audit-history.query';

export class ListAuditHistoryUseCase {
  constructor(private readonly repository: AuditHistoryRepository) {}
  execute(input: AuditHistoryInput = {}): Promise<AuditHistoryPage> {
    return this.repository.list(parseAuditHistoryQuery(input));
  }
}
