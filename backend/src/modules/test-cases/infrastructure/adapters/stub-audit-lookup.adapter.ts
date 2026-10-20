import { Injectable } from '@nestjs/common';
import type { AuditLookupPort } from '../../application/ports/audit-lookup.port';

@Injectable()
export class StubAuditLookupAdapter implements AuditLookupPort {
  existsById(auditId: string): Promise<boolean> {
    return Promise.resolve(typeof auditId === 'string' && auditId.trim().length > 0);
  }
}
