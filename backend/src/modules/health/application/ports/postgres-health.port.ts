export const POSTGRES_HEALTH = Symbol('POSTGRES_HEALTH');

export type PostgresStatus = 'up' | 'down';

export interface PostgresHealthPort {
  /** Operational failures are reported as down, without infrastructure error details. */
  check(): Promise<PostgresStatus>;
}
