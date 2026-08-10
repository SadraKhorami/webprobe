import type { PublicError } from "@webprobe/contracts";

export type ErrorCode =
  | "VALIDATION_ERROR"
  | "AUTHENTICATION_ERROR"
  | "RATE_LIMITED"
  | "CONCURRENCY_LIMITED"
  | "NAVIGATION_ERROR"
  | "NAVIGATION_TIMEOUT"
  | "ACTION_ERROR"
  | "ACTION_TIMEOUT"
  | "EXTRACTION_ERROR"
  | "ASSERTION_FAILED"
  | "BROWSER_CRASH"
  | "WORKER_FAILURE"
  | "UPSTREAM_NETWORK_ERROR"
  | "MOCK_CONFIGURATION_ERROR"
  | "SCHEMA_VALIDATION_ERROR"
  | "ARTIFACT_ERROR"
  | "TARGET_NOT_ALLOWED"
  | "RESPONSE_TOO_LARGE"
  | "NOT_FOUND"
  | "INTERNAL_ERROR";

export class WebProbeError extends Error {
  constructor(
    public readonly code: ErrorCode,
    message: string,
    public readonly statusCode = 500,
    public readonly details?: Record<string, unknown>,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "WebProbeError";
  }

  toPublic(): PublicError {
    return this.details === undefined
      ? { code: this.code, message: this.message }
      : { code: this.code, message: this.message, details: this.details };
  }
}

export function normalizeError(error: unknown): WebProbeError {
  if (error instanceof WebProbeError) return error;
  const message =
    error instanceof Error ? error.message : "An unexpected error occurred.";
  return new WebProbeError("INTERNAL_ERROR", message, 500, undefined, {
    cause: error,
  });
}
