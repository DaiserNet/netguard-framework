import { Evaluation } from '../../domain/audit-evaluation';
import { MAX_NODE_ID_LENGTH, validateLabel } from '../../../test-cases/domain/test-case-validation';

export const DEFAULT_HISTORY_PAGE_SIZE = 20;
export const MAX_HISTORY_PAGE_SIZE = 100;
export const MAX_HISTORY_PAGE = 1000000;

export interface AuditHistoryInput {
  readonly from?: unknown;
  readonly to?: unknown;
  readonly nodeId?: unknown;
  readonly evaluation?: unknown;
  readonly page?: unknown;
  readonly pageSize?: unknown;
}
export interface AuditHistoryQuery {
  readonly from?: Date;
  readonly to?: Date;
  readonly nodeId?: string;
  readonly evaluation?: Evaluation;
  readonly page: number;
  readonly pageSize: number;
}
export class InvalidAuditHistoryQueryError extends Error {}

function utcDate(value: unknown, name: string): Date | undefined {
  if (value === undefined) return undefined;
  // Explicit UTC timestamp, millisecond precision at most; reject normalized invalid dates.
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value)) {
    throw new InvalidAuditHistoryQueryError(name + ' must be an ISO 8601 UTC timestamp ending in Z');
  }
  const date = new Date(value);
  const normalized = value.slice(0, 19) + '.' + (value.slice(19, -1).replace('.', '') || '').padEnd(3, '0') + 'Z';
  if (!Number.isFinite(date.getTime()) || date.toISOString() !== normalized) {
    throw new InvalidAuditHistoryQueryError(name + ' is not a valid date');
  }
  return date;
}
function positiveInteger(value: unknown, fallback: number, maximum: number, name: string): number {
  if (value === undefined) return fallback;
  const parsed = typeof value === 'string' && /^[1-9]\d*$/.test(value) ? Number(value) : value;
  if (typeof parsed !== 'number' || !Number.isSafeInteger(parsed) || parsed < 1 || parsed > maximum) {
    throw new InvalidAuditHistoryQueryError(name + ' must be an integer between 1 and ' + maximum);
  }
  return parsed;
}
export function parseAuditHistoryQuery(input: AuditHistoryInput): AuditHistoryQuery {
  const from = utcDate(input.from, 'from');
  const to = utcDate(input.to, 'to');
  if (from && to && from > to) throw new InvalidAuditHistoryQueryError('from must not be after to');
  let nodeId: string | undefined;
  if (input.nodeId !== undefined) {
    try { nodeId = validateLabel(input.nodeId, 'nodeId', MAX_NODE_ID_LENGTH); }
    catch { throw new InvalidAuditHistoryQueryError('nodeId must be a valid node identifier'); }
  }
  const evaluation = input.evaluation;
  if (evaluation !== undefined && !Object.values(Evaluation).includes(evaluation as Evaluation)) {
    throw new InvalidAuditHistoryQueryError('evaluation must be PASS, FAIL or ERROR');
  }
  return { from, to, nodeId, evaluation: evaluation as Evaluation | undefined,
    page: positiveInteger(input.page, 1, MAX_HISTORY_PAGE, 'page'),
    pageSize: positiveInteger(input.pageSize, DEFAULT_HISTORY_PAGE_SIZE, MAX_HISTORY_PAGE_SIZE, 'pageSize') };
}
