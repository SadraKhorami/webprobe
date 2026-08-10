import Fastify from "fastify";
import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import swagger from "@fastify/swagger";
import swaggerUi from "@fastify/swagger-ui";
import { Type } from "@sinclair/typebox";
import type { RunRequest } from "@webprobe/contracts";
import {
  AsyncJobResponseSchema,
  JobStatusResponseSchema,
  RunRequestSchema,
  RunResultSchema,
} from "@webprobe/contracts";
import { authenticate, normalizeError, WebProbeError } from "@webprobe/core";
import type { ApiDependencies } from "./types.js";
import { RunService } from "./run-service.js";

export async function buildApp(dependencies: ApiDependencies) {
  const app = Fastify({
    logger: {
      level: dependencies.config.NODE_ENV === "test" ? "silent" : "info",
      redact: {
        paths: [
          "req.headers.authorization",
          "req.headers.cookie",
          "body.cookies",
          "body.headers.authorization",
          "body.request.headers.authorization",
        ],
        censor: "[REDACTED]",
      },
    },
  });
  await app.register(cors, { origin: false });
  await app.register(rateLimit, {
    max: 120,
    timeWindow: "1 minute",
    keyGenerator: (request) =>
      request.headers.authorization?.slice(0, 32) ?? request.ip,
    ...(dependencies.rateLimitRedis
      ? { redis: dependencies.rateLimitRedis }
      : {}),
  });
  await app.register(swagger, {
    openapi: {
      info: {
        title: "WebProbe API",
        description:
          "Programmable web execution, scraping, inspection, and QA API",
        version: "1.0.0",
      },
      components: {
        securitySchemes: { bearerAuth: { type: "http", scheme: "bearer" } },
      },
      security: [{ bearerAuth: [] }],
    },
  });
  await app.register(swaggerUi, {
    routePrefix: "/reference",
    uiConfig: { deepLinking: true, docExpansion: "list" },
  });
  const service = new RunService(dependencies);
  app.addHook("onRequest", async (request, reply) => {
    const supplied = request.headers["x-request-id"];
    const requestId =
      typeof supplied === "string" && /^[a-zA-Z0-9_-]{1,100}$/.test(supplied)
        ? supplied
        : request.id;
    reply.header("X-Request-Id", requestId);
    if (!request.url.startsWith("/v1/")) return;
    request.principal = await authenticate(
      request.headers.authorization,
      dependencies.apiKeys,
    );
  });
  app.get(
    "/health",
    {
      schema: {
        tags: ["System"],
        security: [],
        response: { 200: Type.Object({ status: Type.Literal("ok") }) },
      },
    },
    async () => ({ status: "ok" as const }),
  );
  app.get(
    "/ready",
    { schema: { tags: ["System"], security: [] } },
    async (_request, reply) => {
      const checks = await dependencies.ready();
      const ready = checks.postgres && checks.redis;
      return reply
        .code(ready ? 200 : 503)
        .send({ status: ready ? "ready" : "not_ready", checks });
    },
  );
  app.post<{ Body: RunRequest }>(
    "/v1/run",
    {
      schema: {
        tags: ["Execution"],
        summary: "Execute a web probe",
        body: RunRequestSchema,
        response: { 200: RunResultSchema, 202: AsyncJobResponseSchema },
      },
    },
    async (request, reply) => {
      const result = await service.submit(
        request.principal.clientId,
        request.body,
        headerValue(request.headers["idempotency-key"]),
      );
      reply.header(
        "X-Request-Id",
        "request_id" in result ? result.request_id : request.id,
      );
      return reply.code(request.body.mode === "async" ? 202 : 200).send(result);
    },
  );
  app.get<{ Params: { id: string } }>(
    "/v1/jobs/:id",
    {
      schema: {
        tags: ["Jobs"],
        params: Type.Object({
          id: Type.String({ pattern: "^job_[A-Z0-9]+$" }),
        }),
        response: { 200: JobStatusResponseSchema },
      },
    },
    async (request) =>
      service.getJob(request.principal.clientId, request.params.id),
  );
  app.get("/v1/usage", { schema: { tags: ["Usage"] } }, async (request) => {
    const now = new Date();
    const since = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1),
    );
    const usage = await dependencies.runs.usage(
      request.principal.clientId,
      since,
    );
    return {
      period: since.toISOString().slice(0, 7),
      requests: usage.requests,
      browser_seconds: usage.browserSeconds,
      artifact_bytes: usage.artifactBytes,
    };
  });
  app.setErrorHandler((error, request, reply) => {
    const candidate = error as {
      validation?: Array<{ instancePath?: string; message?: string }>;
    };
    const normalized = candidate.validation
      ? new WebProbeError(
          "VALIDATION_ERROR",
          "The execution request is invalid.",
          400,
          {
            validation: candidate.validation.map((item) => ({
              path: item.instancePath,
              message: item.message,
            })),
          },
        )
      : normalizeError(error);
    request.log.error(
      { err: error, error_code: normalized.code },
      "request failed",
    );
    void reply
      .code(normalized.statusCode)
      .send({ error: { ...normalized.toPublic(), request_id: request.id } });
  });
  return app;
}
function headerValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}
