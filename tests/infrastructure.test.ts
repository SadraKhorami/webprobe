import { resolve } from "node:path";
import { Queue, QueueEvents, Worker } from "bullmq";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Redis } from "ioredis";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { RunService } from "../apps/api/src/run-service.js";
import { prepareRunAttempt } from "../apps/browser-worker/src/run-lifecycle.js";
import { loadConfig, UrlPolicy } from "@webprobe/core";
import {
  createDatabase,
  PostgresRunStore,
  apiClients,
} from "@webprobe/database";
import { Crawler, HttpEngine } from "@webprobe/execution";
import {
  BROWSER_QUEUE,
  BullBrowserQueue,
  connectionFromUrl,
  type BrowserJobData,
  type BrowserJobResult,
} from "@webprobe/queue";

const databaseUrl = process.env.TEST_DATABASE_URL;
const redisUrl = process.env.TEST_REDIS_URL;
const enabled = Boolean(databaseUrl && redisUrl);

describe.skipIf(!enabled)(
  "real PostgreSQL, Redis, and BullMQ infrastructure",
  () => {
    const { db, pool } = createDatabase(
      databaseUrl ?? "postgresql://unused:unused@127.0.0.1:1/unused",
    );
    const connection = connectionFromUrl(redisUrl ?? "redis://127.0.0.1:1/15");
    const redis = new Redis(redisUrl ?? "redis://127.0.0.1:1/15", {
      lazyConnect: true,
    });
    const queue = new BullBrowserQueue(connection);
    const runs = new PostgresRunStore(db);
    let clientId: string;

    beforeAll(async () => {
      await migrate(db, { migrationsFolder: resolve("drizzle") });
      await redis.flushdb();
      const [client] = await db
        .insert(apiClients)
        .values({ name: `Infrastructure ${Date.now()}` })
        .returning({ id: apiClients.id });
      clientId = client!.id;
    });

    afterAll(async () => {
      await queue.close();
      await redis.flushdb();
      await redis.quit();
      await pool.end();
    });

    it("deduplicates concurrent async creation and completes through a real BullMQ worker", async () => {
      const policy = new UrlPolicy(true);
      const config = loadConfig({
        NODE_ENV: "test",
        DATABASE_URL: databaseUrl!,
        REDIS_URL: redisUrl!,
        ALLOW_PRIVATE_NETWORKS: "true",
      });
      const service = new RunService({
        config,
        apiKeys: {
          findByPrefix: async () => undefined,
          touch: async () => undefined,
        },
        runs,
        queue,
        http: new HttpEngine({ urlPolicy: policy }),
        crawler: new Crawler(policy),
        targetPolicy: policy,
        webhookPolicy: policy,
        ready: async () => ({ postgres: true, redis: true }),
      });
      const worker = new Worker<BrowserJobData, BrowserJobResult>(
        BROWSER_QUEUE,
        async (job) => {
          await runs.updateStatus(job.data.requestId, "assigned");
          await runs.updateStatus(job.data.requestId, "running");
          await runs.startAttempt(job.data.requestId, 1, "integration-worker");
          const result = {
            request_id: job.data.requestId,
            execution_status: "completed" as const,
            test_status: "passed" as const,
            engine: "browser" as const,
            duration_ms: 5,
            retry_count: 0,
            timings: { total_ms: 5 },
          };
          await runs.finishAttempt(job.data.requestId, 1, "completed");
          await runs.updateStatus(job.data.requestId, "completed", result);
          return { result };
        },
        { connection },
      );

      try {
        const request = {
          url: "http://127.0.0.1:3199/dynamic",
          browser: true,
          mode: "async" as const,
        };
        const [first, duplicate] = await Promise.all([
          service.submit(clientId, request, "race-key"),
          service.submit(clientId, request, "race-key"),
        ]);
        expect(first).toEqual(duplicate);
        if (!("id" in first)) throw new Error("Expected an async response");
        const completed = await queue.wait(first.id, 15_000);
        expect(completed.result.execution_status).toBe("completed");
        expect((await runs.findByJob(first.id, clientId))?.status).toBe(
          "completed",
        );
      } finally {
        await worker.close();
      }
    }, 20_000);

    it("recovers a leased job after its worker disappears", async () => {
      const name = `stalled-${Date.now()}`;
      const runId = `run_stalled_${Date.now()}`;
      await runs.create({
        id: runId,
        jobId: `job_stalled_${Date.now()}`,
        clientId,
        mode: "async",
        status: "queued",
        request: { url: "https://example.com", mode: "async" },
        createdAt: new Date(),
      });
      const stalledQueue = new Queue(name, { connection });
      const events = new QueueEvents(name, { connection });
      let claimed!: () => void;
      const wasClaimed = new Promise<void>((resolveClaimed) => {
        claimed = resolveClaimed;
      });
      const firstWorker = new Worker(
        name,
        async () => {
          await prepareRunAttempt(runs, runId, clientId);
          await runs.startAttempt(runId, 1, "lost-worker");
          claimed();
          return new Promise(() => undefined);
        },
        {
          connection,
          lockDuration: 500,
          stalledInterval: 200,
          maxStalledCount: 1,
        },
      );
      const job = await stalledQueue.add(
        "lease",
        { run: "stalled" },
        { attempts: 2 },
      );
      await wasClaimed;
      await firstWorker.close(true);
      const recoveryWorker = new Worker(
        name,
        async () => {
          await prepareRunAttempt(runs, runId, clientId);
          await runs.finishAttempt(runId, 1, "failed", "WORKER_FAILURE");
          await runs.startAttempt(runId, 2, "recovery-worker");
          const result = {
            request_id: runId,
            execution_status: "completed" as const,
            test_status: "passed" as const,
            engine: "browser" as const,
            duration_ms: 1,
            retry_count: 1,
            timings: { total_ms: 1 },
          };
          await runs.finishAttempt(runId, 2, "completed");
          await runs.updateStatus(runId, "completed", result);
          return { recovered: true };
        },
        {
          connection,
          lockDuration: 500,
          stalledInterval: 200,
          maxStalledCount: 1,
        },
      );
      try {
        await expect(job.waitUntilFinished(events, 15_000)).resolves.toEqual({
          recovered: true,
        });
        expect((await runs.find(runId, clientId))?.status).toBe("completed");
      } finally {
        await recoveryWorker.close();
        await events.close();
        await stalledQueue.obliterate({ force: true });
        await stalledQueue.close();
      }
    }, 20_000);
  },
);
