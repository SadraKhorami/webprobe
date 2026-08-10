import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../apps/api/src/app.js";
import { hashApiKey, loadConfig, UrlPolicy } from "@webprobe/core";
import { MemoryApiKeyStore, MemoryRunStore } from "@webprobe/database";
import { Crawler, HttpEngine } from "@webprobe/execution";
import { MemoryBrowserQueue } from "@webprobe/queue";

const secret = "wp_dev_1234567890abcdef";
describe("WebProbe API", () => {
  let app: FastifyInstance;
  let queue: MemoryBrowserQueue;
  beforeEach(async () => {
    const policy = new UrlPolicy(true);
    queue = new MemoryBrowserQueue();
    app = await buildApp({
      config: loadConfig({ NODE_ENV: "test", ALLOW_PRIVATE_NETWORKS: "true" }),
      apiKeys: new MemoryApiKeyStore([
        {
          clientId: "11111111-1111-1111-1111-111111111111",
          keyId: "key",
          name: "integration",
          prefix: secret.slice(0, 16),
          secretHash: hashApiKey(secret),
          revokedAt: null,
        },
      ]),
      runs: new MemoryRunStore(),
      queue,
      http: new HttpEngine({
        urlPolicy: policy,
        fetch: async () =>
          new Response("<h1>Ready</h1>", {
            status: 200,
            headers: { "content-type": "text/html" },
          }),
      }),
      crawler: new Crawler(policy),
      targetPolicy: policy,
      webhookPolicy: policy,
      ready: async () => ({ postgres: true, redis: true }),
    });
  });
  afterEach(async () => app.close());
  it("rejects unauthenticated and structurally invalid work before execution", async () => {
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/v1/run",
          payload: { url: "https://example.com" },
        })
      ).statusCode,
    ).toBe(401);
    const invalid = await app.inject({
      method: "POST",
      url: "/v1/run",
      headers: { authorization: `Bearer ${secret}` },
      payload: { url: "not-a-url" },
    });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json().error.code).toBe("VALIDATION_ERROR");
  });
  it("executes the HTTP path with stable result headers", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/v1/run",
      headers: { authorization: `Bearer ${secret}` },
      payload: { url: "https://example.com", extract: { title: "h1" } },
    });
    expect(response.statusCode).toBe(200);
    expect(response.headers["x-request-id"]).toBe(response.json().request_id);
    expect(response.json()).toMatchObject({
      execution_status: "completed",
      engine: "http",
      data: { title: "Ready" },
    });
  });
  it("deduplicates async submission per principal", async () => {
    const options = {
      method: "POST" as const,
      url: "/v1/run",
      headers: {
        authorization: `Bearer ${secret}`,
        "idempotency-key": "checkout-1",
      },
      payload: { url: "https://example.com", browser: true, mode: "async" },
    };
    const first = await app.inject(options);
    const second = await app.inject(options);
    expect(first.statusCode).toBe(202);
    expect(second.json().id).toBe(first.json().id);
    expect(queue.jobs).toHaveLength(1);
  });
});
