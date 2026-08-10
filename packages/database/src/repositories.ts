import { and, desc, eq, gte, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import {
  assertTransition,
  type ApiKeyRecord,
  type ApiKeyStore,
  type RunState,
} from "@webprobe/core";
import type {
  JobStatusResponse,
  RunRequest,
  RunResult,
} from "@webprobe/contracts";
import { requiresBrowser } from "@webprobe/contracts";
import * as schema from "./schema.js";

export interface StoredRun {
  id: string;
  jobId?: string;
  clientId: string;
  mode: "sync" | "async";
  status: RunState;
  request: RunRequest;
  result?: RunResult;
  createdAt: Date;
}
export interface RunStore {
  create(run: StoredRun, idempotencyKey?: string): Promise<StoredRun>;
  find(id: string, clientId: string): Promise<StoredRun | undefined>;
  findByJob(jobId: string, clientId: string): Promise<StoredRun | undefined>;
  findIdempotent(
    clientId: string,
    key: string,
    since: Date,
  ): Promise<StoredRun | undefined>;
  updateStatus(id: string, status: RunState, result?: RunResult): Promise<void>;
  startAttempt(runId: string, attempt: number, workerId: string): Promise<void>;
  finishAttempt(
    runId: string,
    attempt: number,
    status: "completed" | "failed",
    errorCode?: string,
  ): Promise<void>;
  recordWebhook(
    runId: string,
    url: string,
    attempt: number,
    statusCode?: number,
    error?: string,
  ): Promise<void>;
  usage(
    clientId: string,
    since: Date,
  ): Promise<{
    requests: number;
    browserSeconds: number;
    artifactBytes: number;
  }>;
}

export class PostgresApiKeyStore implements ApiKeyStore {
  constructor(private readonly db: NodePgDatabase<typeof schema>) {}
  async findByPrefix(prefix: string): Promise<ApiKeyRecord | undefined> {
    const [row] = await this.db
      .select({
        keyId: schema.apiKeys.id,
        clientId: schema.apiClients.id,
        name: schema.apiClients.name,
        prefix: schema.apiKeys.prefix,
        secretHash: schema.apiKeys.secretHash,
        revokedAt: schema.apiKeys.revokedAt,
      })
      .from(schema.apiKeys)
      .innerJoin(
        schema.apiClients,
        eq(schema.apiClients.id, schema.apiKeys.clientId),
      )
      .where(
        and(
          eq(schema.apiKeys.prefix, prefix),
          eq(schema.apiClients.status, "active"),
        ),
      )
      .limit(1);
    return row;
  }
  async touch(keyId: string): Promise<void> {
    await this.db
      .update(schema.apiKeys)
      .set({ lastUsedAt: new Date() })
      .where(eq(schema.apiKeys.id, keyId));
  }
}

export class PostgresRunStore implements RunStore {
  constructor(private readonly db: NodePgDatabase<typeof schema>) {}
  async create(run: StoredRun, idempotencyKey?: string): Promise<StoredRun> {
    const inserted = await this.db
      .insert(schema.runs)
      .values({
        id: run.id,
        jobId: run.jobId,
        clientId: run.clientId,
        mode: run.mode,
        status: run.status,
        url: run.request.url,
        browserEngine: requiresBrowser(run.request) ? "chromium" : null,
        idempotencyKey,
        requestPayload: run.request,
      })
      .onConflictDoNothing()
      .returning({ id: schema.runs.id });
    if (inserted.length) return run;
    if (idempotencyKey) {
      const existing = await this.findIdempotent(
        run.clientId,
        idempotencyKey,
        new Date(0),
      );
      if (existing) return existing;
    }
    throw new Error("Run creation conflicted with an existing record.");
  }
  async find(id: string, clientId: string): Promise<StoredRun | undefined> {
    const [row] = await this.db
      .select()
      .from(schema.runs)
      .where(and(eq(schema.runs.id, id), eq(schema.runs.clientId, clientId)))
      .limit(1);
    return row ? mapRun(row) : undefined;
  }
  async findByJob(
    jobId: string,
    clientId: string,
  ): Promise<StoredRun | undefined> {
    const [row] = await this.db
      .select()
      .from(schema.runs)
      .where(
        and(eq(schema.runs.jobId, jobId), eq(schema.runs.clientId, clientId)),
      )
      .limit(1);
    return row ? mapRun(row) : undefined;
  }
  async findIdempotent(
    clientId: string,
    key: string,
    since: Date,
  ): Promise<StoredRun | undefined> {
    const [row] = await this.db
      .select()
      .from(schema.runs)
      .where(
        and(
          eq(schema.runs.clientId, clientId),
          eq(schema.runs.idempotencyKey, key),
          gte(schema.runs.createdAt, since),
        ),
      )
      .orderBy(desc(schema.runs.createdAt))
      .limit(1);
    return row ? mapRun(row) : undefined;
  }
  async updateStatus(
    id: string,
    status: RunState,
    result?: RunResult,
  ): Promise<void> {
    const now = new Date();
    await this.db.transaction(async (tx) => {
      const [current] = await tx
        .select({ status: schema.runs.status })
        .from(schema.runs)
        .where(eq(schema.runs.id, id))
        .for("update")
        .limit(1);
      if (!current) throw new Error(`Run ${id} does not exist.`);
      assertTransition(current.status, status);
      const [run] = await tx
        .update(schema.runs)
        .set({
          status,
          result,
          startedAt: status === "running" ? now : undefined,
          finishedAt: ["completed", "failed"].includes(status)
            ? now
            : undefined,
          durationMs: result?.duration_ms,
          errorCode: result?.error?.code,
        })
        .where(
          and(eq(schema.runs.id, id), eq(schema.runs.status, current.status)),
        )
        .returning({ clientId: schema.runs.clientId });
      if (!run || !result || !["completed", "failed"].includes(status)) return;
      const artifactBytes =
        result.artifacts?.reduce(
          (total, artifact) => total + artifact.size,
          0,
        ) ?? 0;
      await tx
        .insert(schema.usageRecords)
        .values({
          clientId: run.clientId,
          runId: id,
          engine: result.engine,
          durationMs: result.duration_ms,
          artifactBytes,
        })
        .onConflictDoNothing();
      if (result.actions?.length)
        await tx.insert(schema.runActions).values(
          result.actions.map((action) => ({
            runId: id,
            actionIndex: action.index,
            type: action.type,
            status: action.status,
            durationMs: action.duration_ms,
            error: action.error,
          })),
        );
      if (result.artifacts?.length)
        await tx
          .insert(schema.artifacts)
          .values(
            result.artifacts.map((artifact) => ({
              id: artifact.id,
              runId: id,
              type: artifact.type,
              storageKey: artifact.path,
              mimeType: artifact.mime_type,
              size: artifact.size,
              expiresAt: new Date(artifact.expires_at),
            })),
          )
          .onConflictDoNothing();
    });
  }
  async startAttempt(
    runId: string,
    attempt: number,
    workerId: string,
  ): Promise<void> {
    await this.db
      .insert(schema.runAttempts)
      .values({ runId, attempt, workerId, status: "running" })
      .onConflictDoUpdate({
        target: [schema.runAttempts.runId, schema.runAttempts.attempt],
        set: { workerId, status: "running", startedAt: new Date() },
      });
  }
  async finishAttempt(
    runId: string,
    attempt: number,
    status: "completed" | "failed",
    errorCode?: string,
  ): Promise<void> {
    await this.db
      .update(schema.runAttempts)
      .set({ status, finishedAt: new Date(), errorCode })
      .where(
        and(
          eq(schema.runAttempts.runId, runId),
          eq(schema.runAttempts.attempt, attempt),
        ),
      );
  }
  async recordWebhook(
    runId: string,
    url: string,
    attempt: number,
    statusCode?: number,
    error?: string,
  ): Promise<void> {
    await this.db.insert(schema.webhookDeliveries).values({
      runId,
      url,
      attempt,
      statusCode,
      error,
      deliveredAt:
        statusCode && statusCode >= 200 && statusCode < 300 ? new Date() : null,
    });
  }
  async usage(
    clientId: string,
    since: Date,
  ): Promise<{
    requests: number;
    browserSeconds: number;
    artifactBytes: number;
  }> {
    const [row] = await this.db
      .select({
        requests: sql<number>`count(*)::int`,
        browserSeconds: sql<number>`coalesce(sum(${schema.usageRecords.durationMs}),0)::float / 1000`,
        artifactBytes: sql<number>`coalesce(sum(${schema.usageRecords.artifactBytes}),0)::bigint`,
      })
      .from(schema.usageRecords)
      .where(
        and(
          eq(schema.usageRecords.clientId, clientId),
          gte(schema.usageRecords.createdAt, since),
        ),
      );
    return row ?? { requests: 0, browserSeconds: 0, artifactBytes: 0 };
  }
}

export interface SessionRepository {
  get(clientId: string, name: string): Promise<unknown | undefined>;
  set(
    clientId: string,
    name: string,
    state: unknown,
    expiresAt: Date,
  ): Promise<void>;
}
export class PostgresSessionRepository implements SessionRepository {
  constructor(private readonly db: NodePgDatabase<typeof schema>) {}
  async get(clientId: string, name: string): Promise<unknown | undefined> {
    const [row] = await this.db
      .select({ state: schema.sessions.state })
      .from(schema.sessions)
      .where(
        and(
          eq(schema.sessions.clientId, clientId),
          eq(schema.sessions.name, name),
          gte(schema.sessions.expiresAt, new Date()),
        ),
      )
      .limit(1);
    return row?.state;
  }
  async set(
    clientId: string,
    name: string,
    state: unknown,
    expiresAt: Date,
  ): Promise<void> {
    await this.db
      .insert(schema.sessions)
      .values({ clientId, name, state, expiresAt })
      .onConflictDoUpdate({
        target: [schema.sessions.clientId, schema.sessions.name],
        set: { state, expiresAt, updatedAt: new Date() },
      });
  }
}

function mapRun(row: typeof schema.runs.$inferSelect): StoredRun {
  return {
    id: row.id,
    ...(row.jobId ? { jobId: row.jobId } : {}),
    clientId: row.clientId,
    mode: row.mode,
    status: row.status,
    request: row.requestPayload,
    ...(row.result ? { result: row.result } : {}),
    createdAt: row.createdAt,
  };
}
export function toJobStatus(run: StoredRun): JobStatusResponse {
  return {
    id: run.jobId ?? run.id,
    request_id: run.id,
    status: run.status,
    ...(run.result ? { result: run.result } : {}),
  };
}
