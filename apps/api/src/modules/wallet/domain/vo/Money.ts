import { InvalidValueException, ValueObject } from '@gac/core';

export type Currency = 'BRL';

/** Integer cents. Never a floating point number. */
export class Money extends ValueObject<{ cents: bigint; currency: Currency }> {
  private constructor(cents: bigint, currency: Currency) {
    super({ cents, currency });
  }

  /** Accepts a bigint, a safe integer or a string of digits (optionally negative). */
  static of(cents: bigint | number | string, currency: Currency = 'BRL'): Money {
    if (typeof cents === 'number' && !Number.isSafeInteger(cents)) throw new InvalidValueException(`amount must be integer cents: ${cents}`);
    if (typeof cents === 'string' && !/^-?\d{1,19}$/.test(cents)) throw new InvalidValueException(`amount must be integer cents: ${cents}`);
    return new Money(BigInt(cents), currency);
  }

  static zero(currency: Currency = 'BRL'): Money {
    return new Money(0n, currency);
  }

  get cents(): bigint {
    return this._value.cents;
  }

  get currency(): Currency {
    return this._value.currency;
  }

  /** JSON-safe representation: bigint does not serialize. */
  override toString(): string {
    return this.cents.toString();
  }

  override equals(other?: Money): boolean {
    return !!other && other.cents === this.cents && other.currency === this.currency;
  }
}
