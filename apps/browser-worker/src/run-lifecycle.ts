import { WebProbeError } from "@webprobe/core";
import type { RunResult } from "@webprobe/contracts";
import type { RunStore } from "@webprobe/database";

export async function prepareRunAttempt(
  runs: RunStore,
  requestId: string,
  clientId: string,
): Promise<RunResult | undefined> {
  const run = await runs.find(requestId, clientId);
  if (!run)
    throw new WebProbeError(
      "WORKER_FAILURE",
      `Run ${requestId} does not exist.`,
      500,
    );

  if (run.status === "completed" && run.result) return run.result;
  if (["completed", "failed", "cancelled", "expired"].includes(run.status))
    throw new WebProbeError(
      "WORKER_FAILURE",
      `Run ${requestId} cannot be executed from ${run.status}.`,
      409,
    );

  // A BullMQ retry after a lost worker can find the durable run at either
  // assigned or running. Requeue it explicitly before the new worker claims it.
  if (run.status === "assigned" || run.status === "running")
    await runs.updateStatus(requestId, "queued");
  await runs.updateStatus(requestId, "assigned");
  await runs.updateStatus(requestId, "running");
  return undefined;
}
