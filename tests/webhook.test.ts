import { describe, expect, it, vi } from "vitest";
import { UrlPolicy } from "@webprobe/core";
import { deliverWebhook } from "../apps/browser-worker/src/webhook.js";

class TestUrlPolicy extends UrlPolicy {
  constructor() {
    super(true);
  }
  override async assertAllowed(value: string): Promise<URL> {
    return new URL(value);
  }
}

describe("webhook redirect policy", () => {
  it("does not follow redirects or resend signed payloads", async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(null, {
          status: 307,
          headers: { location: "http://127.0.0.1/internal" },
        }),
    );
    const attempts: Array<{ status?: number; error?: string }> = [];
    await deliverWebhook(
      {
        url: "https://example.com",
        mode: "async",
        webhook: { url: "https://hooks.example.com/probe" },
      },
      {
        request_id: "run_test",
        execution_status: "completed",
        test_status: "passed",
        engine: "http",
        duration_ms: 1,
        retry_count: 0,
        timings: { total_ms: 1 },
      },
      "0123456789abcdef",
      new TestUrlPolicy(),
      async (_attempt, status, error) => {
        attempts.push({
          ...(status ? { status } : {}),
          ...(error ? { error } : {}),
        });
      },
      fetchMock,
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(attempts).toEqual([
      { status: 307, error: "Webhook redirects are not allowed." },
    ]);
  });
});
