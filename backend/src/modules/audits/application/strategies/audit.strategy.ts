import type { JsonObject } from '../../../../shared/domain/json';

export interface AuditContext {
  readonly auditId: string;
  readonly nodeId: string;
  readonly parameters: JsonObject;
}

export interface AuditCommand {
  readonly auditId: string;
  readonly nodeId: string;
  readonly vector: string;
  readonly parameters: JsonObject;
}

/** Future strategies prepare a command; transport and execution belong to adapters/nodes. */
export interface AuditStrategy {
  readonly vector: string;
  prepare(context: AuditContext): AuditCommand;
}
