import { InvalidValueException } from '@gac/core';
import { describe, expect, it } from 'vitest';
import { dayIn, StatementPeriod } from './StatementPeriod.js';

// 02/12/2026 01:30 in São Paulo (UTC-3) is still 01/12 nowhere else but here: 04:30 UTC.
const NOW = new Date('2026-12-02T04:30:00Z');

describe('StatementPeriod', () => {
  it('without dates, is the last 30 days up to today, in São Paulo', () => {
    const period = StatementPeriod.of({ now: NOW });
    expect(period.from).toBe('2026-11-03');
    expect(period.to).toBe('2026-12-02');
  });

  it("today is São Paulo's day, not UTC's", () => {
    expect(dayIn(new Date('2026-12-02T02:59:59Z'))).toBe('2026-12-01');
    expect(dayIn(new Date('2026-12-02T03:00:00Z'))).toBe('2026-12-02');
  });

  it('bounds whole days in São Paulo: from its midnight to the midnight after `to`', () => {
    const period = StatementPeriod.of({ from: '2026-11-01', to: '2026-11-30', now: NOW });
    expect(period.startsAt.toISOString()).toBe('2026-11-01T03:00:00.000Z');
    expect(period.endsBefore.toISOString()).toBe('2026-12-01T03:00:00.000Z');
  });

  it('only `from`: up to today; only `to`: the 30 days before it', () => {
    expect(StatementPeriod.of({ from: '2026-11-20', now: NOW })).toMatchObject({ from: '2026-11-20', to: '2026-12-02' });
    expect(StatementPeriod.of({ to: '2026-06-30', now: NOW })).toMatchObject({ from: '2026-06-01', to: '2026-06-30' });
  });

  it('one day is a valid period', () => {
    const period = StatementPeriod.of({ from: '2026-12-01', to: '2026-12-01', now: NOW });
    expect(period.endsBefore.getTime() - period.startsAt.getTime()).toBe(86_400_000);
  });

  it('refuses dates that are not YYYY-MM-DD or do not exist', () => {
    for (const bad of ['01/12/2026', '2026-1-1', '2026-02-30', '2026-13-01', 'today']) {
      expect(() => StatementPeriod.of({ from: bad, to: '2026-12-01', now: NOW })).toThrow(InvalidValueException);
    }
  });

  it('refuses `from` after `to`', () => {
    expect(() => StatementPeriod.of({ from: '2026-12-02', to: '2026-12-01', now: NOW })).toThrow('from must not be after to');
  });

  it('accepts up to 366 days and refuses more', () => {
    expect(() => StatementPeriod.of({ from: '2025-12-02', to: '2026-12-02', now: NOW })).not.toThrow();
    expect(() => StatementPeriod.of({ from: '2025-12-01', to: '2026-12-02', now: NOW })).toThrow('at most 366 days');
  });
});
