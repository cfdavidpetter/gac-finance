export abstract class ValueObject<T> {
  protected constructor(protected readonly _value: T) {}

  get value(): T {
    return this._value;
  }

  equals(other?: ValueObject<T>): boolean {
    return !!other && other.constructor === this.constructor && JSON.stringify(other._value) === JSON.stringify(this._value);
  }
}
