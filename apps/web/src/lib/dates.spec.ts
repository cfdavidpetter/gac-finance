import { describe, expect, it } from 'vitest';
import { addDays, dayLabel, dayOf, daysIn, formatDay, formatTime, isDay, lastDays } from './dates';

// 02/12/2026 01:30 in São Paulo; still 01/12 in UTC-3, already 02/12 in UTC.
const NOW = new Date('2026-12-02T04:30:00Z');

describe('dates', () => {
  it("a day is São Paulo's", () => {
    expect(dayOf('2026-12-02T02:59:59Z')).toBe('2026-12-01');
    expect(dayOf('2026-12-02T03:00:00Z')).toBe('2026-12-02');
  });

  it('the last N days end today and count today', () => {
    expect(lastDays(30, NOW)).toEqual({ from: '2026-11-03', to: '2026-12-02' });
    expect(lastDays(1, NOW)).toEqual({ from: '2026-12-02', to: '2026-12-02' });
    expect(daysIn('2026-11-03', '2026-12-02')).toBe(30);
  });

  it('adds days across months and years', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('only real YYYY-MM-DD days are days', () => {
    expect(isDay('2026-12-02')).toBe(true);
    for (const bad of ['', null, undefined, '02/12/2026', '2026-02-30', '2026-13-01']) expect(isDay(bad)).toBe(false);
  });

  it('labels days as people say them', () => {
    expect(dayLabel('2026-12-02', NOW)).toBe('Hoje');
    expect(dayLabel('2026-12-01', NOW)).toBe('Ontem');
    expect(dayLabel('2026-11-20', NOW)).toBe('20 de nov.');
    expect(dayLabel('2025-11-20', NOW)).toBe('20 de nov. de 2025');
  });

  it('formats a day and a time in São Paulo', () => {
    expect(formatDay('2026-11-03')).toBe('03/11/2026');
    expect(formatTime('2026-12-02T17:30:00Z')).toBe('14:30');
  });
});
