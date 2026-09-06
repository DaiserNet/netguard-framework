import type { AuditEvidenceSnapshot } from '../../../audits/domain/audit-evidence';
import type { TelemetryEvent } from '../../domain/telemetry-event';
export const TELEMETRY_REPOSITORY = Symbol('TELEMETRY_REPOSITORY');
export interface TelemetryRepository {
  /** False on an identical redelivery; true after a new atomic telemetry/evidence write. */
  append(event: TelemetryEvent, evidence: AuditEvidenceSnapshot): Promise<boolean | void>;
}
