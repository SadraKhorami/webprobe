import { WebProbeError } from "./errors.js";

const RETRYABLE = new Set([
  "WORKER_FAILURE",
  "BROWSER_CRASH",
  "UPSTREAM_NETWORK_ERROR",
  "NAVIGATION_TIMEOUT",
]);
export function shouldRetry(
  error: unknown,
  attempt: number,
  maxAttempts = 3,
): boolean {
  return (
    attempt < maxAttempts &&
    error instanceof WebProbeError &&
    RETRYABLE.has(error.code)
  );
}
export function retryDelay(attempt: number): number {
  return Math.min(30_000, 500 * 2 ** Math.max(0, attempt - 1));
}
