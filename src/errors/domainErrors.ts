import type { ErrorCode } from '../../shared/contract';

export type DomainErrorKind =
  'validation' | 'not_found' | 'conflict' | 'unauthorized' | 'forbidden';

// Framework-free: services throw these, and only errorHandler maps a kind to
// an HTTP status code.
export class DomainError extends Error {
  constructor(
    readonly kind: DomainErrorKind,
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class ValidationError extends DomainError {
  constructor(message: string) {
    super('validation', 'VALIDATION_ERROR', message);
  }
}

export class NotFoundError extends DomainError {
  constructor(code: ErrorCode, message: string) {
    super('not_found', code, message);
  }
}

export class ConflictError extends DomainError {
  constructor(code: ErrorCode, message: string) {
    super('conflict', code, message);
  }
}

/** No valid credentials: missing, malformed, expired, or forged token. */
export class UnauthorizedError extends DomainError {
  constructor(message: string = 'A valid bearer token is required.') {
    super('unauthorized', 'UNAUTHORIZED', message);
  }
}

/** Valid credentials, but not allowed to perform this action. */
export class ForbiddenError extends DomainError {
  constructor(message: string) {
    super('forbidden', 'FORBIDDEN', message);
  }
}
