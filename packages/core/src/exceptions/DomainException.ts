/** Broken business rule. `code` is stable and shared with the frontend. */
export class DomainException extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly statusCode = 422,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

/** A value object or entity received a value that breaks its invariants. */
export class InvalidValueException extends DomainException {
  constructor(message: string) {
    super('VALIDATION_ERROR', message, 400);
  }
}

/** The aggregate changed since it was loaded (optimistic locking). */
export class ConcurrencyException extends DomainException {
  constructor(aggregate: string, id: string) {
    super('CONCURRENT_MODIFICATION', `${aggregate} ${id} was modified by another request, try again`, 409);
  }
}
