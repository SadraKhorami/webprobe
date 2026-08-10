import {
  assertTransition,
  type ApiKeyRecord,
  type ApiKeyStore,
  type RunState,
} from "@webprobe/core";
import type { RunResult } from "@webprobe/contracts";
import type { RunStore, StoredRun } from "./repositories.js";

export class MemoryApiKeyStore implements ApiKeyStore {
  constructor(private readonly records: ApiKeyRecord[]) {}
  async findByPrefix(prefix: string): Promise<ApiKeyRecord | undefined> {
    return this.records.find((record) => record.prefix === prefix);
  }
  async touch(): Promise<void> {}
}
export class MemoryRunStore implements RunStore {
  readonly runs = new Map<string, StoredRun>();
  private readonly idempotency = new Map<string, string>();
  async create(run: StoredRun, key?: string): Promise<StoredRun> {
    if (key) {
      const existingId = this.idempotency.get(`${run.clientId}:${key}`);
      const existing = existingId ? this.runs.get(existingId) : undefined;
      if (existing) return existing;
    }
    this.runs.set(run.id, run);
    if (key) this.idempotency.set(`${run.clientId}:${key}`, run.id);
    return run;
  }
  async find(id: string, clientId: string): Promise<StoredRun | undefined> {
    const run = this.runs.get(id);
    return run?.clientId === clientId ? run : undefined;
  }
  async findByJob(
    jobId: string,
    clientId: string,
  ): Promise<StoredRun | undefined> {
    return [...this.runs.values()].find(
      (run) => run.jobId === jobId && run.clientId === clientId,
    );
  }
  async findIdempotent(
    clientId: string,
    key: string,
    since: Date,
  ): Promise<StoredRun | undefined> {
    const id = this.idempotency.get(`${clientId}:${key}`);
    const run = id ? this.runs.get(id) : undefined;
    return run && run.createdAt >= since ? run : undefined;
  }
  async updateStatus(
    id: string,
    status: RunState,
    result?: RunResult,
  ): Promise<void> {
    const run = this.runs.get(id);
    if (run) {
      assertTransition(run.status, status);
      this.runs.set(id, { ...run, status, ...(result ? { result } : {}) });
    }
  }
  async startAttempt(): Promise<void> {}
  async finishAttempt(): Promise<void> {}
  async recordWebhook(): Promise<void> {}
  async usage(clientId: string): Promise<{
    requests: number;
    browserSeconds: number;
    artifactBytes: number;
  }> {
    const runs = [...this.runs.values()].filter(
      (run) => run.clientId === clientId,
    );
    return {
      requests: runs.length,
      browserSeconds: runs.reduce(
        (sum, run) =>
          sum +
          (run.result?.engine === "browser"
            ? run.result.duration_ms / 1000
            : 0),
        0,
      ),
      artifactBytes: runs.reduce(
        (sum, run) =>
          sum +
          (run.result?.artifacts?.reduce(
            (size, artifact) => size + artifact.size,
            0,
          ) ?? 0),
        0,
      ),
    };
  }
}
