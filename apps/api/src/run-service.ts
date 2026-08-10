import type {
  AsyncJobResponse,
  JobStatusResponse,
  RunRequest,
  RunResult,
} from "@webprobe/contracts";
import { PLATFORM_LIMITS, requiresBrowser } from "@webprobe/contracts";
import {
  createJobId,
  createRunId,
  Semaphore,
  validateRunSemantics,
  WebProbeError,
} from "@webprobe/core";
import { toJobStatus } from "@webprobe/database";
import type { ApiDependencies } from "./types.js";

export class RunService {
  private readonly httpConcurrency: Semaphore;
  constructor(private readonly dependencies: ApiDependencies) {
    this.httpConcurrency = new Semaphore(dependencies.config.HTTP_CONCURRENCY);
  }
  async submit(
    clientId: string,
    request: RunRequest,
    idempotencyKey?: string,
  ): Promise<RunResult | AsyncJobResponse> {
    validateRunSemantics(request);
    await this.dependencies.targetPolicy.assertAllowed(request.url);
    if (request.webhook)
      await this.dependencies.webhookPolicy.assertAllowed(request.webhook.url);
    if (request.mode === "async")
      return this.enqueue(clientId, request, idempotencyKey);
    const requestId = createRunId();
    if (requiresBrowser(request)) {
      const jobId = createJobId();
      const stored = {
        id: requestId,
        jobId,
        clientId,
        mode: "sync" as const,
        status: "queued" as const,
        request,
        createdAt: new Date(),
      };
      await this.dependencies.runs.create(stored);
      await this.dependencies.queue.enqueue({
        jobId,
        requestId,
        clientId,
        request,
        enqueuedAt: Date.now(),
      });
      try {
        const { result } = await this.dependencies.queue.wait(
          jobId,
          (request.timeout ?? PLATFORM_LIMITS.executionTimeoutMs) + 10_000,
        );
        return result;
      } catch (error) {
        throw new WebProbeError(
          "WORKER_FAILURE",
          "The execution worker did not return a result in time.",
          504,
          { job_id: jobId },
          { cause: error },
        );
      }
    }
    const stored = {
      id: requestId,
      clientId,
      mode: "sync" as const,
      status: "running" as const,
      request,
      createdAt: new Date(),
    };
    await this.dependencies.runs.create(stored);
    await this.dependencies.runs.startAttempt(requestId, 1, "api-http");
    const result = await this.httpConcurrency.run(() =>
      request.crawl
        ? this.dependencies.crawler.execute(requestId, request)
        : this.dependencies.http.execute(requestId, request),
    );
    const finalStatus =
      result.execution_status === "completed" ? "completed" : "failed";
    await this.dependencies.runs.finishAttempt(
      requestId,
      1,
      finalStatus,
      result.error?.code,
    );
    await this.dependencies.runs.updateStatus(requestId, finalStatus, result);
    return result;
  }
  private async enqueue(
    clientId: string,
    request: RunRequest,
    idempotencyKey?: string,
  ): Promise<AsyncJobResponse> {
    if (idempotencyKey) {
      if (idempotencyKey.length > 255)
        throw new WebProbeError(
          "VALIDATION_ERROR",
          "Idempotency-Key must not exceed 255 characters.",
          400,
        );
      const existing = await this.dependencies.runs.findIdempotent(
        clientId,
        idempotencyKey,
        new Date(Date.now() - 86_400_000),
      );
      if (existing)
        return {
          id: existing.jobId ?? existing.id,
          request_id: existing.id,
          status: "queued",
        };
    }
    const requestId = createRunId();
    const jobId = createJobId();
    const stored = await this.dependencies.runs.create(
      {
        id: requestId,
        jobId,
        clientId,
        mode: "async",
        status: "queued",
        request,
        createdAt: new Date(),
      },
      idempotencyKey,
    );
    if (stored.id !== requestId)
      return {
        id: stored.jobId ?? stored.id,
        request_id: stored.id,
        status: "queued",
      };
    await this.dependencies.queue.enqueue({
      jobId,
      requestId,
      clientId,
      request,
      enqueuedAt: Date.now(),
    });
    return { id: jobId, request_id: requestId, status: "queued" };
  }
  async getJob(clientId: string, jobId: string): Promise<JobStatusResponse> {
    const run = await this.dependencies.runs.findByJob(jobId, clientId);
    if (!run) throw new WebProbeError("NOT_FOUND", "Job was not found.", 404);
    return toJobStatus(run);
  }
}
