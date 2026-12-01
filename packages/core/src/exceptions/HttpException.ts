import type { ZodError } from 'zod';

export type ErrorItem = { code: string; message: string };

/** Error that already knows its HTTP status. Rendered as `{ statusCode, traceId, errors }`. */
export class HttpException extends Error {
  constructor(
    readonly errors: ErrorItem[],
    readonly statusCode: number,
  ) {
    super(errors.map((e) => e.message).join('; '));
    this.name = new.target.name;
  }

  static fromZod(error: ZodError): ErrorItem[] {
    return error.issues.map((issue) => ({
      code: 'VALIDATION_ERROR',
      message: issue.path.length ? `${issue.path.join('.')}: ${issue.message}` : issue.message,
    }));
  }
}

export class BadRequestException extends HttpException {
  constructor(errors: ErrorItem[]) {
    super(errors, 400);
  }
}

export class UnauthorizedException extends HttpException {
  constructor(errors: ErrorItem[]) {
    super(errors, 401);
  }
}

export class ForbiddenException extends HttpException {
  constructor(errors: ErrorItem[]) {
    super(errors, 403);
  }
}

export class NotFoundException extends HttpException {
  constructor(errors: ErrorItem[]) {
    super(errors, 404);
  }
}

export class ConflictException extends HttpException {
  constructor(errors: ErrorItem[]) {
    super(errors, 409);
  }
}

export class TooManyRequestsException extends HttpException {
  constructor(
    errors: ErrorItem[],
    readonly retryAfterSeconds: number,
  ) {
    super(errors, 429);
  }
}

export class ServiceUnavailableException extends HttpException {
  constructor(errors: ErrorItem[]) {
    super(errors, 503);
  }
}
