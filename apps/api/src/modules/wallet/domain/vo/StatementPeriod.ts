import { InvalidValueException } from '@gac/core';
import { StatementLimits } from '@gac/contracts';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MS_PER_DAY = 86_400_000;
const { timeZone } = StatementLimits;

/**
 * Calendar days in São Paulo time, both included. `from` and `to` are what the user picked; `startsAt` and
 * `endsBefore` are the instants that bound them, so 30/11 means up to 23:59:59.999 of that day in São Paulo.
 */
export class StatementPeriod {
  private constructor(
    readonly from: string,
    readonly to: string,
  ) {}

  /** Without `to`, today; without `from`, the last 30 days up to `to`. */
  static of(input: { from?: string; to?: string; now: Date }): StatementPeriod {
    const to = input.to === undefined ? dayIn(input.now) : parseDay(input.to, 'to');
    const from = input.from === undefined ? addDays(to, 1 - StatementLimits.defaultDays) : parseDay(input.from, 'from');
    if (from > to) throw new InvalidValueException('from must not be after to');
    if (daysBetween(from, to) + 1 > StatementLimits.maxDays) {
      throw new InvalidValueException(`the period must have at most ${StatementLimits.maxDays} days`);
    }
    return new StatementPeriod(from, to);
  }

  get startsAt(): Date {
    return midnightOf(this.from);
  }

  get endsBefore(): Date {
    return midnightOf(addDays(this.to, 1));
  }
}

/** The calendar day of an instant in São Paulo, as YYYY-MM-DD. */
export function dayIn(instant: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(instant);
}

function parseDay(value: string, field: string): string {
  const parsed = DAY.test(value) ? new Date(`${value}T00:00:00Z`) : null;
  // A day that does not exist (02-30) is either invalid or rolls over to another day.
  const valid = parsed !== null && !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value);
  if (!valid) throw new InvalidValueException(`${field} must be a date as YYYY-MM-DD`);
  return value;
}

function addDays(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * MS_PER_DAY).toISOString().slice(0, 10);
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / MS_PER_DAY);
}

/** The instant the day starts in São Paulo, whatever its offset that day. */
function midnightOf(day: string): Date {
  const asUtc = Date.parse(`${day}T00:00:00Z`);
  let instant = asUtc - offsetAt(asUtc);
  // On a day the offset changes, the first guess can land on the other side of the change.
  const settled = asUtc - offsetAt(instant);
  if (settled !== instant) instant = settled;
  return new Date(instant);
}

/** How far São Paulo's wall clock is from UTC at an instant, in ms (negative: behind UTC). */
function offsetAt(instant: number): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(instant));
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const wall = Date.UTC(part('year'), part('month') - 1, part('day'), part('hour'), part('minute'), part('second'));
  return wall - Math.floor(instant / 1000) * 1000;
}
