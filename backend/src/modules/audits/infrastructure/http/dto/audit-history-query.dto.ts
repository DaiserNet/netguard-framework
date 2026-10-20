import { IsOptional } from 'class-validator';
import type { AuditHistoryInput } from '../../../application/queries/audit-history.query';

// Keep raw values (including repeated query parameters) for the explicit application parser.
// Decorators declare the accepted parameters for the existing global whitelist pipe.
export class AuditHistoryQueryDto implements AuditHistoryInput {
  @IsOptional() from?: unknown;
  @IsOptional() to?: unknown;
  @IsOptional() nodeId?: unknown;
  @IsOptional() evaluation?: unknown;
  @IsOptional() page?: unknown;
  @IsOptional() pageSize?: unknown;
}
