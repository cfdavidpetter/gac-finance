import type { Clock } from '@gac/core';

export class SystemClock implements Clock {
  now(): Date {
    return new Date();
  }
}
