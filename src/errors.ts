import type { ErrorRequestHandler, RequestHandler } from "express";

/** A failure the caller is told about. Its message is safe to show. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function validationError(message: string) {
  return new ApiError(400, "VALIDATION_ERROR", message);
}

export const notFoundHandler: RequestHandler = () => {
  throw new ApiError(404, "NOT_FOUND", "Route not found");
};

export const errorHandler: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) {
    console.error("Unexpected error:", error);
    // The response is already under way: let Express close the connection.
    next(error);
    return;
  }

  const { status, code, message } = toApiError(error);
  res.status(status).json({ error: { code, message } });
};

function toApiError(error: unknown) {
  if (error instanceof ApiError) {
    return error;
  }
  if (isMalformedRequest(error)) {
    // Not logged: the error holds the request body, which can have a password.
    return validationError("The request is malformed");
  }
  console.error("Unexpected error:", error);
  return new ApiError(500, "INTERNAL_ERROR", "Internal server error");
}

/** Express gives a 4xx status to its errors about an unreadable body or URL. */
function isMalformedRequest(error: unknown) {
  return (
    error instanceof Error &&
    "status" in error &&
    typeof error.status === "number" &&
    error.status >= 400 &&
    error.status < 500
  );
}
