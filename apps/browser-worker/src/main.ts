import { Worker } from "bullmq";
import pino from "pino";
import {
  BrowserEngine,
  ChromiumPool,
  FileArtifactStore,
  SafeEgressProxy,
  type BrowserSessionStore,
  type StorageState,
} from "@webprobe/browser";
import { createSafeFetch, loadConfig, UrlPolicy } from "@webprobe/core";
import {
  createDatabase,
  PostgresRunStore,
  PostgresSessionRepository,
} from "@webprobe/database";
import { Crawler, HttpEngine } from "@webprobe/execution";
import {
  BROWSER_QUEUE,
  connectionFromUrl,
  type BrowserJobData,
  type BrowserJobResult,
} from "@webprobe/queue";
import { requiresBrowser } from "@webprobe/contracts";
import { prepareRunAttempt } from "./run-lifecycle.js";
import { deliverWebhook } from "./webhook.js";

const config = loadConfig();
const log = pino({
  level: "info",
  redact: ["request.headers.authorization", "request.cookies"],
});
const { pool, db } = createDatabase(config.DATABASE_URL);
const runs = new PostgresRunStore(db);
const sessionRepository = new PostgresSessionRepository(db);
const sessions: BrowserSessionStore = {
  get: async (clientId, name) =>
    (await sessionRepository.get(clientId, name)) as StorageState | undefined,
  set: async (clientId, name, state, ttlSeconds) =>
    sessionRepository.set(
      clientId,
      name,
      state,
      new Date(Date.now() + ttlSeconds * 1000),
    ),
};
const policy = new UrlPolicy(config.ALLOW_PRIVATE_NETWORKS);
const webhookPolicy = new UrlPolicy(false);
const executionTransport = createSafeFetch(policy);
const webhookTransport = createSafeFetch(webhookPolicy);
const egressProxy = new SafeEgressProxy(policy);
const proxyServer = await egressProxy.start();
const browserPool = new ChromiumPool(proxyServer);
const browser = new BrowserEngine({
  pool: browserPool,
  artifacts: new FileArtifactStore(config.ARTIFACT_ROOT),
  sessions,
  urlPolicy: policy,
});
const http = new HttpEngine({
  urlPolicy: policy,
  fetch: executionTransport.fetch,
});
const crawler = new Crawler(policy, executionTransport.fetch);
const worker = new Worker<BrowserJobData, BrowserJobResult>(
  BROWSER_QUEUE,
  async (job) => {
    const { requestId, clientId, request, enqueuedAt } = job.data;
    const workerId = worker.id;
    const attempt = job.attemptsMade + 1;
    const browserRequired = requiresBrowser(request);
    const child = log.child({
      request_id: requestId,
      client_id: clientId,
      worker_id: workerId,
      retry_attempt: job.attemptsMade,
    });
    child.info(
      {
        execution_mode: browserRequired
          ? "browser"
          : request.crawl
            ? "crawler"
            : "http",
      },
      "run started",
    );
    const persistedResult = await prepareRunAttempt(runs, requestId, clientId);
    if (persistedResult) return { result: persistedResult };
    if (attempt > 1)
      await runs.finishAttempt(
        requestId,
        attempt - 1,
        "failed",
        "WORKER_FAILURE",
      );
    await runs.startAttempt(requestId, attempt, workerId);
    const result = browserRequired
      ? await browser.execute(
          requestId,
          clientId,
          request,
          Date.now() - enqueuedAt,
        )
      : request.crawl
        ? await crawler.execute(requestId, request)
        : await http.execute(requestId, request);
    result.retry_count = job.attemptsMade;
    const retryable =
      result.error &&
      [
        "WORKER_FAILURE",
        "BROWSER_CRASH",
        "UPSTREAM_NETWORK_ERROR",
        "NAVIGATION_TIMEOUT",
      ].includes(result.error.code) &&
      attempt < 3;
    if (retryable) {
      await runs.finishAttempt(
        requestId,
        attempt,
        "failed",
        result.error?.code,
      );
      await runs.updateStatus(requestId, "queued");
      throw new Error(`Transient execution failure: ${result.error?.code}`);
    }
    await runs.finishAttempt(
      requestId,
      attempt,
      result.execution_status === "completed" ? "completed" : "failed",
      result.error?.code,
    );
    await runs.updateStatus(
      requestId,
      result.execution_status === "completed" ? "completed" : "failed",
      result,
    );
    await deliverWebhook(
      request,
      result,
      config.WEBHOOK_SIGNING_SECRET,
      webhookPolicy,
      async (deliveryAttempt, statusCode, error) =>
        runs.recordWebhook(
          requestId,
          request.webhook?.url ?? "",
          deliveryAttempt,
          statusCode,
          error,
        ),
      webhookTransport.fetch,
    );
    child.info(
      {
        duration: result.duration_ms,
        status: result.execution_status,
        error_code: result.error?.code,
      },
      "run finished",
    );
    return { result };
  },
  {
    connection: connectionFromUrl(config.REDIS_URL),
    concurrency: config.BROWSER_CONCURRENCY,
    lockDuration: 90_000,
    stalledInterval: 30_000,
    maxStalledCount: 2,
  },
);
worker.on("error", (error) => log.error({ err: error }, "worker error"));
worker.on("failed", (job, error) =>
  log.error({ err: error, request_id: job?.data.requestId }, "job failed"),
);
const shutdown = async () => {
  await worker.close();
  await browserPool.close();
  await egressProxy.close();
  await executionTransport.close();
  await webhookTransport.close();
  await pool.end();
};
process.on("SIGTERM", () => void shutdown());
process.on("SIGINT", () => void shutdown());
log.info({ concurrency: config.BROWSER_CONCURRENCY }, "browser worker ready");
