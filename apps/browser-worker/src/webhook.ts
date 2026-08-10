import { createHmac, randomUUID } from "node:crypto";
import type { RunRequest, RunResult } from "@webprobe/contracts";
import { PLATFORM_LIMITS } from "@webprobe/contracts";
import { type FetchLike, UrlPolicy } from "@webprobe/core";

export async function deliverWebhook(
  request: RunRequest,
  result: RunResult,
  secret: string,
  policy: UrlPolicy,
  record: (
    attempt: number,
    statusCode?: number,
    error?: string,
  ) => Promise<void> = async () => undefined,
  fetchImpl: FetchLike = fetch,
): Promise<void> {
  if (!request.webhook) return;
  await policy.assertAllowed(request.webhook.url);
  const payload = JSON.stringify({
    event:
      result.execution_status === "completed" ? "run.completed" : "run.failed",
    request_id: result.request_id,
    status: result.execution_status,
    result,
  });
  const deliveryId = randomUUID();
  const signature = createHmac("sha256", secret).update(payload).digest("hex");
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const response = await fetchImpl(request.webhook.url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "webprobe-delivery": deliveryId,
          "webprobe-signature": `sha256=${signature}`,
        },
        body: payload,
        signal: AbortSignal.timeout(PLATFORM_LIMITS.webhookTimeoutMs),
        redirect: "manual",
      });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        await record(
          attempt,
          response.status,
          "Webhook redirects are not allowed.",
        );
        return;
      }
      await record(attempt, response.status);
      if (response.ok) return;
    } catch (error) {
      await record(
        attempt,
        undefined,
        error instanceof Error ? error.message : "Webhook delivery failed.",
      );
    }
    if (attempt < 3)
      await new Promise((resolve) =>
        setTimeout(resolve, 500 * 2 ** (attempt - 1)),
      );
  }
}
