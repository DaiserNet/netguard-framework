import { TestVector } from '../../../test-cases/domain/enums/test-vector';
import { ExpectedResult } from '../../../test-cases/domain/enums/expected-result';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../shared/infrastructure/persistence/prisma.service';
import type { JsonObject } from '../../../../shared/domain/json';
import type { AuditEvidenceRepository } from '../../application/ports/audit-evidence.repository';
import { AuditEvidenceConsistencyError, type AuditRecord } from '../../domain/audit-evidence';

@Injectable()
export class PrismaAuditEvidenceRepository implements AuditEvidenceRepository {
  constructor(private readonly prisma: PrismaService) {}
  async findByAuditId(auditId: string): Promise<AuditRecord | null> {
    // auditId already groups HU-007 cases; AuditLog is an unrelated MQTT log contract.
    const cases = await this.prisma.testCase.findMany({
      where: { auditId },
      include: { executions: { include: { telemetryEvents: { include: { evidence: true } } } } },
    });
    if (cases.length === 0) return null;
    return { auditId, testCases: cases.map(({ executions, ...testCase }) => ({
      ...testCase, vector: testCase.vector as TestVector, expectedResult: testCase.expectedResult as ExpectedResult,
      executions: executions.map(({ telemetryEvents, ...execution }) => ({
        ...execution,
        evidence: telemetryEvents.map(event => {
          const snapshot = event.evidence;
          if (!snapshot || snapshot.executionId !== event.executionId || snapshot.auditId !== event.auditId
            || snapshot.sourceNodeId !== event.sourceNodeId || snapshot.targetId !== event.targetId
            || snapshot.vector !== event.vector || typeof event.details !== 'object'
            || event.details === null || Array.isArray(event.details)) throw new AuditEvidenceConsistencyError();
          return { ...snapshot, vector: snapshot.vector as TestVector, expectedResult: snapshot.expectedResult as ExpectedResult, observedResult: event.observedResult as ExpectedResult, timestamp: event.timestamp,
            receivedAt: event.receivedAt, details: event.details as JsonObject, eventId: event.eventId };
        }),
      })),
    })) };
  }
}

