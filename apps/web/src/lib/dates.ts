import { StatementLimits } from '@gac/contracts';

/** Calendar days as YYYY-MM-DD, always in São Paulo time: the same days the API filters by. */
export type Day = string;

const { timeZone } = StatementLimits;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MS_PER_DAY = 86_400_000;

const isoDay = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
const shortDay = new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', day: 'numeric', month: 'short' });
const longDay = new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' });
const numericDay = new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric' });
const time = new Intl.DateTimeFormat('pt-BR', { timeZone, hour: '2-digit', minute: '2-digit' });

/** The day of an instant in São Paulo. */
export function dayOf(instant: Date | string): Day {
  return isoDay.format(new Date(instant));
}

export function today(now = new Date()): Day {
  return dayOf(now);
}

export function addDays(day: Day, days: number): Day {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * MS_PER_DAY).toISOString().slice(0, 10);
}

/** A real day as YYYY-MM-DD (not 2026-02-30). */
export function isDay(value: string | null | undefined): value is Day {
  if (!value || !DAY.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value);
}

/** Days from `from` to `to`, both counted. */
export function daysIn(from: Day, to: Day): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / MS_PER_DAY) + 1;
}

/** The last `days` days up to today. */
export function lastDays(days: number, now = new Date()): { from: Day; to: Day } {
  const to = today(now);
  return { from: addDays(to, 1 - days), to };
}

/** Heading of a day in a list: "Hoje", "Ontem", "2 de dez." or, in another year, "2 de dez. de 2025". */
export function dayLabel(day: Day, now = new Date()): string {
  const current = today(now);
  if (day === current) return 'Hoje';
  if (day === addDays(current, -1)) return 'Ontem';
  const date = new Date(`${day}T00:00:00Z`);
  return (day.slice(0, 4) === current.slice(0, 4) ? shortDay : longDay).format(date);
}

/** "03/11/2026". */
export function formatDay(day: Day): string {
  return numericDay.format(new Date(`${day}T00:00:00Z`));
}

/** "14:30", in São Paulo. */
export function formatTime(instant: string): string {
  return time.format(new Date(instant));
}
