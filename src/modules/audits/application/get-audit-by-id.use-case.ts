import { AuditNotFoundError } from '../../test-cases/domain/errors/test-case.errors';
import { AuditEvidenceConsistencyError, type AuditRecord } from '../domain/audit-evidence';
import type { AuditEvidenceRepository } from './ports/audit-evidence.repository';

export class GetAuditByIdUseCase {
  constructor(private readonly repository: AuditEvidenceRepository) {}
  async execute(auditId: string): Promise<AuditRecord> {
    const audit = await this.repository.findByAuditId(auditId);
    if (!audit) throw new AuditNotFoundError(auditId);
    if (audit.auditId !== auditId) throw new AuditEvidenceConsistencyError();
    const testCases = audit.testCases.map(testCase => {
      if (testCase.auditId !== auditId) throw new AuditEvidenceConsistencyError();
      const executions = testCase.executions.map(execution => {
        if (execution.testCaseId !== testCase.id || execution.nodeId !== testCase.sourceNodeId) throw new AuditEvidenceConsistencyError();
        for (const evidence of execution.evidence) {
          if (evidence.auditId !== auditId || evidence.testCaseId !== testCase.id
            || evidence.executionId !== execution.executionId || evidence.nodeId !== execution.nodeId
            || evidence.sourceNodeId !== execution.nodeId) throw new AuditEvidenceConsistencyError();
        }
        return { ...execution, evidence: [...execution.evidence].sort((a, b) =>
          a.timestamp.getTime() - b.timestamp.getTime() || a.receivedAt.getTime() - b.receivedAt.getTime()
          || a.telemetryId.localeCompare(b.telemetryId)) };
      }).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.executionId.localeCompare(b.executionId));
      return { ...testCase, executions };
    }).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id));
    return { auditId, testCases };
  }
}

