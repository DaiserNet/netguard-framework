import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../shared/infrastructure/persistence/prisma.service';
import type { JsonValue } from '../../../../shared/domain/json';
import { AuditEvidenceConflictError, AuditEvidenceConsistencyError, type AuditEvidenceSnapshot } from '../../../audits/domain/audit-evidence';
import type { TelemetryRepository } from '../../application/ports/telemetry.repository';
import type { TelemetryEvent } from '../../domain/telemetry-event';

function canonical(value: JsonValue): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value !== null && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key]!)).join(',') + '}';
  }
  return JSON.stringify(value);
}

@Injectable()
export class PrismaTelemetryRepository implements TelemetryRepository {
  constructor(private readonly prisma: PrismaService) {}
  async append(event: TelemetryEvent, evidence: AuditEvidenceSnapshot): Promise<boolean> {
    // Receipt time is intentionally excluded: a redelivery is the same producer event.
    const payload = {
      executionId: event.executionId, auditId: event.auditId, sourceNodeId: event.sourceNodeId,
      targetId: event.targetId, vector: event.vector, observedResult: event.observedResult, details: event.details,
      ...(event.eventId === undefined ? {} : { eventId: event.eventId }),
      ...(event.durationMs === undefined ? {} : { durationMs: event.durationMs }),
    };
    const eventDigest = createHash('sha256').update(canonical({ ...payload, timestamp: event.timestamp.toISOString() })).digest('hex');
    const eventKey = event.eventId === undefined ? 'sha256:' + eventDigest : 'id:' + event.eventId;
    try {
      // Nested create is atomic: neither telemetry nor its snapshot can be committed alone.
      await this.prisma.telemetryEvent.create({
        data: { ...event, eventKey, eventDigest, evidence: { create: evidence } },
      });
      return true;
    } catch (error: unknown) {
      if (typeof error !== 'object' || error === null || !('code' in error) || error.code !== 'P2002') throw error;
      const existing = await this.prisma.telemetryEvent.findUnique({
        where: { executionId_eventKey: { executionId: event.executionId, eventKey } },
        include: { evidence: true },
      });
      if (!existing) throw error;
      if (existing.eventDigest !== eventDigest) throw new AuditEvidenceConflictError();
      if (!existing.evidence) throw new AuditEvidenceConsistencyError();
      // First receipt and snapshot remain intact, including under concurrent redelivery.
      return false;
    }
  }
}

