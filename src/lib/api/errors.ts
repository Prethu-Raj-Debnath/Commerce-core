/**
 * Typed errors carried from module services and auth guards up to the Route
 * Handler boundary, where a single wrapper maps them to HTTP responses.
 *
 * Domain code throws these; it never builds a Response itself. See
 * `docs/architecture/backend.md`.
 */

export type ApiErrorCode =
  | "BAD_REQUEST"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "INVARIANT_VIOLATION"
  | "RATE_LIMITED"
  | "PAYMENT_PROVIDER_ERROR"
  | "INTERNAL";

export class ApiError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode;
  readonly details?: unknown;

  constructor(
    status: number,
    code: ApiErrorCode,
    message: string,
    details?: unknown,
  ) {
    super(message);
    this.name = new.target.name;
    this.status = status;
    this.code = code;
    this.details = details;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class BadRequestError extends ApiError {
  constructor(message = "Bad request", details?: unknown) {
    super(400, "BAD_REQUEST", message, details);
  }
}

export class UnauthorizedError extends ApiError {
  constructor(message = "Authentication required") {
    super(401, "UNAUTHORIZED", message);
  }
}

export class ForbiddenError extends ApiError {
  constructor(message = "You do not have permission to perform this action") {
    super(403, "FORBIDDEN", message);
  }
}

export class NotFoundError extends ApiError {
  constructor(message = "Resource not found") {
    super(404, "NOT_FOUND", message);
  }
}

export class ConflictError extends ApiError {
  constructor(message = "Conflict", details?: unknown) {
    super(409, "CONFLICT", message, details);
  }
}

/**
 * A business invariant was unmet — e.g. publishing a product with no category
 * or no variant (DEC-019). Distinct from BAD_REQUEST: the payload was
 * well-formed, the state simply doesn't allow the operation.
 */
export class InvariantError extends ApiError {
  constructor(message = "Operation violates a business rule", details?: unknown) {
    super(422, "INVARIANT_VIOLATION", message, details);
  }
}

/**
 * The payment provider could not be reached or refused the request (DEC-002).
 * The message is deliberately generic: provider messages, ids, keys, and
 * request parameters must never reach a client or a log (DEC-031).
 */
export class PaymentProviderError extends ApiError {
  constructor() {
    super(502, "PAYMENT_PROVIDER_ERROR", "Payment provider error.");
  }
}

export class TooManyRequestsError extends ApiError {
  readonly retryAfterSeconds: number;

  constructor(
    retryAfterSeconds: number,
    message = "Too many requests. Please try again shortly.",
  ) {
    super(429, "RATE_LIMITED", message);
    this.retryAfterSeconds = Math.max(1, Math.ceil(retryAfterSeconds));
  }
}
