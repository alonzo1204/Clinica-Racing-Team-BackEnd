export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}
export class ValidationError extends HttpError {
  constructor() {
    super(400, "VALIDATION_ERROR", "Invalid request");
  }
}
export class BadRequestError extends HttpError {
  constructor() {
    super(400, "BAD_REQUEST", "Bad Request");
  }
}
export class UnauthorizedError extends HttpError {
  constructor() {
    super(401, "UNAUTHORIZED", "Unauthorized");
  }
}
export class ForbiddenError extends HttpError {
  constructor() {
    super(403, "FORBIDDEN", "Forbidden");
  }
}
export class NotFoundError extends HttpError {
  constructor() {
    super(404, "NOT_FOUND", "Not Found");
  }
}
export class ConflictError extends HttpError {
  constructor() {
    super(409, "CONFLICT", "Conflict");
  }
}
export class TooManyRequestsError extends HttpError {
  constructor() {
    super(429, "TOO_MANY_REQUESTS", "Too Many Requests");
  }
}
export class InternalServerError extends HttpError {
  constructor() {
    super(500, "INTERNAL_SERVER_ERROR", "Internal Server");
  }
}
export class ServiceUnavailableError extends HttpError {
  constructor() {
    super(503, "SERVICE_UNAVAILABLE", "Service Unavailable");
  }
}
