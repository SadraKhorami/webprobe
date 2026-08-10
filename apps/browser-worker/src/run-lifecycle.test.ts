import { describe, expect, it } from "vitest";
import type { RunResult } from "@webprobe/contracts";
import { MemoryRunStore } from "@webprobe/database";
import { prepareRunAttempt } from "./run-lifecycle.js";

const clientId = "client_recovery";

describe("worker run recovery", () => {
  it("requeues a run left running by a lost worker before reclaiming it", async () => {
    const runs = new MemoryRunStore();
    await runs.create({
      id: "run_recovery",
      jobId: "job_recovery",
      clientId,
      mode: "async",
      status: "running",
      request: { url: "https://example.com", mode: "async" },
      createdAt: new Date(),
    });

    await expect(
      prepareRunAttempt(runs, "run_recovery", clientId),
    ).resolves.toBeUndefined();
    expect((await runs.find("run_recovery", clientId))?.status).toBe("running");
  });

  it("returns an already persisted result instead of executing it twice", async () => {
    const runs = new MemoryRunStore();
    const result: RunResult = {
      request_id: "run_complete",
      execution_status: "completed",
      test_status: "passed",
      engine: "browser",
      duration_ms: 1,
      retry_count: 0,
      timings: { total_ms: 1 },
    };
    await runs.create({
      id: "run_complete",
      jobId: "job_complete",
      clientId,
      mode: "async",
      status: "completed",
      request: { url: "https://example.com", mode: "async" },
      result,
      createdAt: new Date(),
    });

    await expect(
      prepareRunAttempt(runs, "run_complete", clientId),
    ).resolves.toBe(result);
  });
});
