import { describe, expect, it } from 'vitest';
import { formatMediaTime } from './utils';

describe('formatMediaTime', () => {
  it('shows tenths, seconds and minutes for clip positions', () => {
    expect(formatMediaTime(0)).toBe('0:00.0');
    expect(formatMediaTime(0.4)).toBe('0:00.4');
    expect(formatMediaTime(1.99)).toBe('0:01.9');
    expect(formatMediaTime(9.96)).toBe('0:09.9');
    expect(formatMediaTime(61.25)).toBe('1:01.2');
    expect(formatMediaTime(600)).toBe('10:00.0');
  });

  it('treats missing or negative times as the start of the clip', () => {
    expect(formatMediaTime(Number.NaN)).toBe('0:00.0');
    expect(formatMediaTime(Number.POSITIVE_INFINITY)).toBe('0:00.0');
    expect(formatMediaTime(-5)).toBe('0:00.0');
  });
});
