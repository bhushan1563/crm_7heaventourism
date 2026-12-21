import { describe, expect, it } from 'vitest';
import { formatHours, formatMinutes } from './duration';

describe('formatMinutes', () => {
  it('reads naturally', () => {
    expect(formatMinutes(0)).toBe('0 min');
    expect(formatMinutes(-5)).toBe('0 min');
    expect(formatMinutes(undefined)).toBe('0 min');
    expect(formatMinutes(35)).toBe('35 min');
    expect(formatMinutes(60)).toBe('1h');
    expect(formatMinutes(85)).toBe('1h 25m');
    expect(formatMinutes(120)).toBe('2h');
    expect(formatMinutes(1500)).toBe('25h');
  });
  it('turns hours into hours and minutes', () => {
    expect(formatHours(6.5)).toBe('6h 30m');
    expect(formatHours(0)).toBe('0 min');
  });
});
