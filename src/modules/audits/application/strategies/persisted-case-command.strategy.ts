import type { AuditCommand, AuditContext, AuditStrategy } from './audit.strategy';

/** Only serializes persisted parameters. Does not execute or evaluate an audit vector. */
export class PersistedCaseCommandStrategy implements AuditStrategy {
  constructor(readonly vector: string) {}

  prepare(context: AuditContext): AuditCommand {
    return {
      auditId: context.auditId,
      nodeId: context.nodeId,
      vector: this.vector,
      parameters: { ...context.parameters },
    };
  }
}
