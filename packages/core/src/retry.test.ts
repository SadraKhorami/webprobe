import { describe, expect, it } from "vitest";
import { WebProbeError } from "./errors.js";
import { shouldRetry } from "./retry.js";
describe("retry decisions", () => {
  it("retries transient infrastructure errors only within the attempt budget", () => {
    expect(shouldRetry(new WebProbeError("BROWSER_CRASH", "crashed"), 1)).toBe(
      true,
    );
    expect(shouldRetry(new WebProbeError("ACTION_ERROR", "selector"), 1)).toBe(
      false,
    );
    expect(shouldRetry(new WebProbeError("BROWSER_CRASH", "crashed"), 3)).toBe(
      false,
    );
  });
});
