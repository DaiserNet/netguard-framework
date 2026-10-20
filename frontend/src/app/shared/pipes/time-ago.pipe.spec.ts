import { describe, expect, it } from 'vitest';
import { TimeAgoPipe } from './time-ago.pipe';

describe('TimeAgoPipe', () => {
  const pipe = new TimeAgoPipe();

  it('should return "-" for null or undefined', () => {
    expect(pipe.transform(null)).toBe('-');
    expect(pipe.transform(undefined)).toBe('-');
    expect(pipe.transform('')).toBe('-');
  });

  it('should return "-" for invalid date string', () => {
    expect(pipe.transform('invalid-date')).toBe('-');
  });

  it('should return "ahora" for events less than 10 seconds ago', () => {
    const recent = new Date(Date.now() - 5 * 1000).toISOString();
    expect(pipe.transform(recent)).toBe('ahora');
  });

  it('should return seconds for events between 10 and 59 seconds ago', () => {
    const past = new Date(Date.now() - 35 * 1000).toISOString();
    expect(pipe.transform(past)).toBe('hace 35s');
  });

  it('should return minutes for events between 1 and 59 minutes ago', () => {
    const past = new Date(Date.now() - 5 * 60 * 1000).toISOString();
    expect(pipe.transform(past)).toBe('hace 5m');
  });

  it('should return hours for events between 1 and 23 hours ago', () => {
    const past = new Date(Date.now() - 3 * 3600 * 1000).toISOString();
    expect(pipe.transform(past)).toBe('hace 3h');
  });

  it('should return days for events older than 24 hours', () => {
    const past = new Date(Date.now() - 48 * 3600 * 1000).toISOString();
    expect(pipe.transform(past)).toBe('hace 2d');
  });
});
