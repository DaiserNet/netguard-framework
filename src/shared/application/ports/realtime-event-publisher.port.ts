import type { NodeStatus } from '../../../modules/nodes/domain/node-status';
import type { ExecutionStatus } from '../../../modules/test-cases/domain/test-execution';
import type { ExpectedResult } from '../../../modules/test-cases/domain/enums/expected-result';
import type { Evaluation } from '../../../modules/audits/domain/audit-evaluation';

export interface ResultPayload {
  readonly sourceNodeId: string;
  readonly targetId: string;
  readonly expectedResult: ExpectedResult | null;
  readonly observedResult: ExpectedResult | null;
  readonly status: ExecutionStatus;
}
export interface RealtimeCorrelation {
  readonly auditId: string | null;
  readonly executionId: string | null;
  readonly testCaseId: string | null;
  readonly nodeId: string;
}
type EventBody =
  | { readonly eventType: 'node.status.changed'; readonly payload: { readonly previousStatus: NodeStatus; readonly status: NodeStatus } }
  | { readonly eventType: 'execution.status.changed'; readonly payload: ResultPayload }
  | { readonly eventType: 'evidence.stored'; readonly payload: ResultPayload & { readonly timestamp: string } }
  | { readonly eventType: 'audit.evaluated'; readonly payload: ResultPayload & { readonly evaluation: Evaluation } };
export type RealtimeEvent = RealtimeCorrelation & EventBody & {
  readonly version: 1;
  /** UTC ISO-8601 server time of the change (notification time for uncorrelated node events). */
  readonly occurredAt: string;
};
export const REALTIME_EVENT_PUBLISHER = Symbol('REALTIME_EVENT_PUBLISHER');
export interface RealtimeEventPublisherPort {
  publish(event: RealtimeEvent): Promise<void> | void;
}

/** Best effort: notification failure must never change the committed business outcome. */
export async function publishRealtime(publisher: RealtimeEventPublisherPort | undefined, event: RealtimeEvent): Promise<void> {
  try { await publisher?.publish(event); }
  catch { console.warn('Realtime publication failed: ' + event.eventType); }
}
