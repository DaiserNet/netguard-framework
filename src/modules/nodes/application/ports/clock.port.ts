export const CLOCK_PORT = Symbol('CLOCK_PORT');

export interface ClockPort {
  /** Return the authoritative current date and time. */
  now(): Date;
}
