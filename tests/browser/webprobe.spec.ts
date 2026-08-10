import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect } from "@playwright/test";
import {
  BrowserEngine,
  ChromiumPool,
  FileArtifactStore,
  MemoryBrowserSessionStore,
  SafeEgressProxy,
} from "@webprobe/browser";
import { UrlPolicy } from "@webprobe/core";
import { Crawler } from "@webprobe/execution";

let pool: ChromiumPool;
let proxy: SafeEgressProxy;
let engine: BrowserEngine;
test.beforeAll(async () => {
  const root = await mkdtemp(join(tmpdir(), "webprobe-artifacts-"));
  const policy = new UrlPolicy(true);
  proxy = new SafeEgressProxy(policy);
  pool = new ChromiumPool(await proxy.start());
  engine = new BrowserEngine({
    pool,
    artifacts: new FileArtifactStore(root),
    sessions: new MemoryBrowserSessionStore(),
    urlPolicy: policy,
  });
});
test.afterAll(async () => {
  await pool.close();
  await proxy.close();
});

test("renders dynamic content in an isolated Chromium context", async () => {
  const result = await engine.execute("run_dynamic", "client-a", {
    url: "http://127.0.0.1:3199/dynamic",
    browser: true,
    wait_for: { selector: ".loaded" },
    extract: { rendered: ".loaded" },
  });
  expect(result).toMatchObject({
    execution_status: "completed",
    engine: "browser",
    data: { rendered: "Rendered" },
  });
});

test("injects a failed checkout dependency and explains the UI behavior", async () => {
  const result = await engine.execute("run_checkout", "client-a", {
    url: "http://127.0.0.1:3199/checkout",
    browser: true,
    mock: [
      {
        url: "**/api/payment",
        response: { status: 500, json: { error: "provider_down" } },
      },
    ],
    actions: [
      { type: "click", selector: "#pay" },
      { type: "wait_for", selector: ".payment-error" },
    ],
    capture: { network: true, console: true, screenshot: true },
    assert: [
      { type: "visible", selector: ".payment-error" },
      { type: "url_contains", value: "/checkout" },
      { type: "console_errors", max: 2 },
    ],
  });
  expect(result.execution_status).toBe("completed");
  expect(result.test_status).toBe("passed");
  expect(result.mocks?.matched).toBe(1);
  expect(
    result.network?.some(
      (entry) => entry.url.endsWith("/api/payment") && entry.status === 500,
    ),
  ).toBe(true);
  expect(result.console).toHaveLength(2);
  expect(result.artifacts?.[0]?.size).toBeGreaterThan(0);
});

test("reports a response contract violation after deterministic mutation", async () => {
  const result = await engine.execute("run_contract", "client-a", {
    url: "http://127.0.0.1:3199/contract",
    browser: true,
    modify_response: [
      { url: "**/api/success", json_patch: { products: null } },
    ],
    wait_for: { selector: "#done" },
    actions: [{ type: "wait", duration_ms: 100 }],
    capture: { responses: true },
    validate: {
      responses: [
        {
          url: "**/api/success",
          schema: { type: "object", required: ["products"] },
        },
      ],
    },
  });
  expect(result.execution_status).toBe("completed");
  expect(result.test_status).toBe("failed");
  expect(result.contracts?.[0]).toMatchObject({ valid: false });
});

test("keeps a delayed dependency pending without duplicate requests", async () => {
  const result = await engine.execute("run_slow", "client-a", {
    url: "http://127.0.0.1:3199/slow-ui",
    browser: true,
    mock: [
      {
        url: "**/api/slow",
        delay_ms: 1_000,
        response: { status: 200, json: { slow: true } },
      },
    ],
    actions: [
      { type: "click", selector: "#load" },
      { type: "wait", duration_ms: 100 },
    ],
    capture: { network: true },
    assert: [{ type: "visible", selector: ".spinner" }],
    extract: { requests: "#count" },
  });
  expect(result.test_status).toBe("passed");
  expect(result.data?.requests).toBe("1");
});

test("crawls a bounded fixture and finds broken links and assets", async () => {
  const crawler = new Crawler(new UrlPolicy(true));
  const result = await crawler.execute("run_crawl", {
    url: "http://127.0.0.1:3199/",
    crawl: { depth: 1, same_origin: true, max_pages: 10 },
  });
  expect(result.crawl?.pages).toBeGreaterThan(1);
  expect(
    result.crawl?.broken_links.some((link) => link.target.endsWith("/broken")),
  ).toBe(true);
  expect(
    result.crawl?.failed_assets.some((asset) =>
      asset.url.endsWith("/assets/missing.png"),
    ),
  ).toBe(true);
});
