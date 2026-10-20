import type { TestCaseProps } from '../../../test-cases/domain/entities/test-case';
import type { TestExecution } from '../../../test-cases/domain/test-execution';
import type { TelemetryEvent } from '../../../test-cases/domain/telemetry-event';
export interface StoreAuditEvidenceInput {
  event: TelemetryEvent;
  execution: TestExecution;
  testCase: TestCaseProps;
}
export interface StoreAuditEvidencePort {
  execute(input: StoreAuditEvidenceInput): Promise<void>;
}

