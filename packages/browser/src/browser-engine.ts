import { readFile } from "node:fs/promises";
import type {
  BrowserContext,
  Page,
  Request,
  Response,
  Route,
} from "playwright";
import type {
  Action,
  ActionResult,
  ArtifactReference,
  ConsoleEntry,
  ContractResult,
  ExtractionIssue,
  ExtractionLeaf,
  NetworkEntry,
  PageError,
  RunRequest,
  RunResult,
} from "@webprobe/contracts";
import { PLATFORM_LIMITS } from "@webprobe/contracts";
import {
  normalizeError,
  redactHeaders,
  redactValue,
  UrlPolicy,
  WebProbeError,
} from "@webprobe/core";
import { evaluateAssertions, validateContract } from "@webprobe/execution";
import { ChromiumPool } from "./browser-pool.js";
import type { ArtifactStore } from "./artifacts.js";
import { firstMatchingRule, mergeJsonPatch } from "./matcher.js";
import type { BrowserSessionStore } from "./session-store.js";

interface BrowserEngineOptions {
  pool: ChromiumPool;
  artifacts: ArtifactStore;
  sessions: BrowserSessionStore;
  urlPolicy: UrlPolicy;
}
interface CaptureState {
  network: NetworkEntry[];
  console: ConsoleEntry[];
  errors: PageError[];
  responseBodies: Map<string, unknown>;
  requestStarts: Map<Request, number>;
  mocksMatched: number;
}

export class BrowserEngine {
  constructor(private readonly options: BrowserEngineOptions) {}
  async execute(
    requestId: string,
    clientId: string,
    request: RunRequest,
    queuedMs = 0,
  ): Promise<RunResult> {
    const started = Date.now();
    let context: BrowserContext | undefined;
    const artifacts: ArtifactReference[] = [];
    const state: CaptureState = {
      network: [],
      console: [],
      errors: [],
      responseBodies: new Map(),
      requestStarts: new Map(),
      mocksMatched: 0,
    };
    try {
      await this.options.urlPolicy.assertAllowed(request.url);
      const browser = await this.options.pool.get();
      const profile =
        typeof request.browser === "object"
          ? request.browser.profile
          : undefined;
      const savedState = request.session
        ? await this.options.sessions.get(clientId, request.session)
        : undefined;
      context = await browser.newContext({
        serviceWorkers: "block",
        ...(profile?.user_agent ? { userAgent: profile.user_agent } : {}),
        ...(profile?.locale ? { locale: profile.locale } : {}),
        ...(profile?.timezone ? { timezoneId: profile.timezone } : {}),
        ...(profile?.color_scheme ? { colorScheme: profile.color_scheme } : {}),
        ...(profile?.viewport ? { viewport: profile.viewport } : {}),
        ...(profile?.device_scale_factor
          ? { deviceScaleFactor: profile.device_scale_factor }
          : {}),
        ...(profile?.mobile !== undefined ? { isMobile: profile.mobile } : {}),
        ...(profile?.touch !== undefined ? { hasTouch: profile.touch } : {}),
        ...(savedState ? { storageState: savedState } : {}),
        extraHTTPHeaders: shapeHeaders(request),
      });
      context.setDefaultTimeout(PLATFORM_LIMITS.actionTimeoutMs);
      context.setDefaultNavigationTimeout(PLATFORM_LIMITS.navigationTimeoutMs);
      if (request.capture?.trace)
        await context.tracing.start({
          screenshots: true,
          snapshots: true,
          sources: true,
        });
      if (request.cookies?.length)
        await context.addCookies(
          request.cookies.map((cookie) => ({
            ...cookie,
            ...(cookie.domain ? {} : { url: new URL(request.url).origin }),
          })),
        );
      await context.route("**/*", async (route) =>
        this.handleRoute(route, request, state),
      );
      const page = await context.newPage();
      this.attachCapture(page, request, state);
      await applyNetworkProfile(context, page, request.network);
      if (request.storage)
        await page.addInitScript((storage) => {
          for (const [key, value] of Object.entries(storage.local ?? {}))
            localStorage.setItem(key, value);
          for (const [key, value] of Object.entries(storage.session ?? {}))
            sessionStorage.setItem(key, value);
        }, request.storage);
      const navigationStarted = Date.now();
      const response = await page.goto(request.url, {
        waitUntil: request.wait_until ?? "load",
        timeout: Math.min(
          request.timeout ?? PLATFORM_LIMITS.navigationTimeoutMs,
          PLATFORM_LIMITS.navigationTimeoutMs,
        ),
      });
      const renderMs = Date.now() - navigationStarted;
      if (request.wait) await page.waitForTimeout(request.wait);
      if (request.wait_for)
        await page
          .locator(request.wait_for.selector)
          .waitFor(
            request.wait_for.timeout === undefined
              ? {}
              : { timeout: request.wait_for.timeout },
          );
      const actionStarted = Date.now();
      const actions = await this.executeActions(
        page,
        requestId,
        request.actions ?? [],
        artifacts,
      );
      const actionsMs = Date.now() - actionStarted;
      const extracted = await extractPage(page, request.extract ?? {});
      const duration = Date.now() - started;
      const assertions = await evaluateAssertions(request.assert ?? [], {
        ...(response ? { status: response.status() } : {}),
        url: page.url(),
        title: await page.title(),
        data: extracted.data,
        durationMs: duration,
        consoleErrors:
          state.console.filter((entry) => entry.level === "error").length +
          state.errors.length,
        failedRequests: state.network.filter(
          (entry) => entry.failed || (entry.status ?? 0) >= 400,
        ).length,
        element: async (selector) => {
          const locator = page.locator(selector).first();
          const exists = (await locator.count()) > 0;
          return {
            exists,
            visible: exists && (await locator.isVisible()),
            text: exists ? ((await locator.textContent()) ?? "") : "",
          };
        },
      });
      const contracts = validateCapturedContracts(request, state);
      if (request.capture?.screenshot)
        artifacts.push(
          await this.captureScreenshot(
            page,
            requestId,
            request.capture.screenshot,
          ),
        );
      if (request.capture?.trace) {
        const path = await this.options.artifacts.path(requestId, "trace.zip");
        await context.tracing.stop({ path });
        artifacts.push(
          await artifactFromPath(
            this.options.artifacts,
            requestId,
            path,
            "trace",
            "zip",
            "application/zip",
          ),
        );
      }
      if (request.session)
        await this.options.sessions.set(
          clientId,
          request.session,
          await context.storageState(),
          PLATFORM_LIMITS.maxSessionTtlSeconds,
        );
      const testFailed =
        assertions.some((item) => !item.passed) ||
        contracts.some((item) => !item.valid);
      return {
        request_id: requestId,
        execution_status: actions.some((action) => action.status === "failed")
          ? "failed"
          : "completed",
        test_status:
          assertions.length || contracts.length
            ? testFailed
              ? "failed"
              : "passed"
            : "not_evaluated",
        engine: "browser",
        duration_ms: duration,
        retry_count: 0,
        page: {
          ...(response
            ? {
                status: response.status(),
                headers: redactHeaders(await response.allHeaders()) as Record<
                  string,
                  string
                >,
              }
            : {}),
          url: request.url,
          final_url: page.url(),
          title: await page.title(),
        },
        data: extracted.data,
        ...(extracted.issues.length
          ? { extraction_issues: extracted.issues }
          : {}),
        ...(actions.length ? { actions } : {}),
        ...(assertions.length ? { assertions } : {}),
        ...(request.capture?.network ? { network: state.network } : {}),
        ...(request.capture?.console ? { console: state.console } : {}),
        ...(state.errors.length ? { errors: state.errors } : {}),
        ...(contracts.length ? { contracts } : {}),
        ...(artifacts.length ? { artifacts } : {}),
        mocks: { matched: state.mocksMatched },
        timings: {
          queued_ms: queuedMs,
          render_ms: renderMs,
          actions_ms: actionsMs,
          total_ms: duration,
        },
      };
    } catch (error) {
      const normalized = normalizeBrowserError(error);
      const duration = Date.now() - started;
      return {
        request_id: requestId,
        execution_status: "failed",
        test_status: "not_evaluated",
        engine: "browser",
        duration_ms: duration,
        retry_count: 0,
        ...(artifacts.length ? { artifacts } : {}),
        timings: { queued_ms: queuedMs, total_ms: duration },
        error: normalized.toPublic(),
      };
    } finally {
      await context?.close().catch(() => undefined);
    }
  }

  private async handleRoute(
    route: Route,
    request: RunRequest,
    state: CaptureState,
  ): Promise<void> {
    const target = route.request();
    if (/^https?:/i.test(target.url())) {
      try {
        await this.options.urlPolicy.assertAllowed(target.url());
      } catch {
        await route.abort("blockedbyclient");
        return;
      }
    }
    const mock = firstMatchingRule(
      request.mock ?? [],
      target.url(),
      target.method(),
    );
    if (mock) {
      state.mocksMatched += 1;
      if (mock.delay_ms)
        await new Promise((resolve) => setTimeout(resolve, mock.delay_ms));
      if (mock.abort) {
        await route.abort(mock.abort);
        return;
      }
      if (mock.response) {
        const body =
          mock.response.json !== undefined
            ? JSON.stringify(mock.response.json)
            : mock.response.body;
        await route.fulfill({
          status: mock.response.status ?? 200,
          ...(mock.response.headers ? { headers: mock.response.headers } : {}),
          ...(body !== undefined ? { body } : {}),
          ...(mock.response.json !== undefined
            ? { contentType: "application/json" }
            : {}),
        });
        return;
      }
    }
    const intercept = firstMatchingRule(
      request.intercept ?? [],
      target.url(),
      target.method(),
    );
    if (intercept) {
      if (intercept.action === "abort") {
        await route.abort(intercept.abort ?? "failed");
        return;
      }
      if (intercept.action === "mock") {
        const body =
          intercept.response?.json !== undefined
            ? JSON.stringify(intercept.response.json)
            : intercept.response?.body;
        await route.fulfill({
          status: intercept.response?.status ?? 200,
          ...(intercept.response?.headers
            ? { headers: intercept.response.headers }
            : {}),
          ...(body !== undefined ? { body } : {}),
          ...(intercept.response?.json !== undefined
            ? { contentType: "application/json" }
            : {}),
        });
        return;
      }
      if (intercept.action === "modify_request") {
        const headers = { ...target.headers(), ...(intercept.headers ?? {}) };
        for (const key of intercept.remove_headers ?? [])
          for (const actual of Object.keys(headers))
            if (actual.toLowerCase() === key.toLowerCase())
              delete headers[actual];
        await route.continue({
          headers,
          ...(intercept.body !== undefined ? { postData: intercept.body } : {}),
        });
        return;
      }
    }
    const modification = firstMatchingRule(
      request.modify_response ?? [],
      target.url(),
    );
    if (modification) {
      const response = await route.fetch();
      const headers = { ...response.headers() };
      for (const key of modification.remove_headers ?? [])
        delete headers[key.toLowerCase()];
      Object.assign(headers, modification.headers ?? {});
      let body = await response.body();
      if (modification.json_patch) {
        const parsed = JSON.parse(body.toString("utf8"));
        body = Buffer.from(
          JSON.stringify(mergeJsonPatch(parsed, modification.json_patch)),
        );
      }
      await route.fulfill({ response, headers, body });
      return;
    }
    await route.continue();
  }

  private attachCapture(
    page: Page,
    request: RunRequest,
    state: CaptureState,
  ): void {
    page.on("console", (message) =>
      state.console.push({
        level: message.type(),
        message: message.text(),
        timestamp: new Date().toISOString(),
      }),
    );
    page.on("pageerror", (error) =>
      state.errors.push({
        type: "pageerror",
        message: error.message,
        ...(error.stack ? { stack: error.stack } : {}),
        timestamp: new Date().toISOString(),
      }),
    );
    page.on("request", (entry) => state.requestStarts.set(entry, Date.now()));
    page.on("requestfailed", (entry) =>
      state.network.push({
        method: entry.method(),
        url: entry.url(),
        resource_type: entry.resourceType(),
        duration_ms:
          Date.now() - (state.requestStarts.get(entry) ?? Date.now()),
        failed: entry.failure()?.errorText ?? "failed",
        ...(request.capture?.requests
          ? {
              request_headers: redactHeaders(entry.headers()) as Record<
                string,
                string
              >,
              request_body: redactValue(safePostData(entry)),
            }
          : {}),
      }),
    );
    page.on("response", async (response) => {
      const entry = response.request();
      const network: NetworkEntry = {
        method: entry.method(),
        url: response.url(),
        status: response.status(),
        resource_type: entry.resourceType(),
        duration_ms:
          Date.now() - (state.requestStarts.get(entry) ?? Date.now()),
      };
      if (request.capture?.requests) {
        network.request_headers = redactHeaders(entry.headers()) as Record<
          string,
          string
        >;
        network.request_body = redactValue(safePostData(entry));
      }
      if (request.capture?.responses || request.validate?.responses) {
        network.response_headers = redactHeaders(
          await response.allHeaders(),
        ) as Record<string, string>;
        const body = await safeResponseBody(response);
        state.responseBodies.set(response.url(), body);
        if (request.capture?.responses)
          network.response_body = redactValue(body);
      }
      state.network.push(network);
    });
  }

  private async executeActions(
    page: Page,
    requestId: string,
    actions: readonly Action[],
    artifacts: ArtifactReference[],
  ): Promise<ActionResult[]> {
    const output: ActionResult[] = [];
    for (const [index, action] of actions.entries()) {
      const started = Date.now();
      const startedAt = new Date().toISOString();
      try {
        await executeAction(page, action, async (_name, bytes, mime, ext) => {
          artifacts.push(
            await this.options.artifacts.put(
              requestId,
              "screenshot",
              ext,
              bytes,
              mime,
            ),
          );
        });
        output.push({
          index,
          type: action.type,
          started_at: startedAt,
          duration_ms: Date.now() - started,
          status: "completed",
        });
      } catch (error) {
        const normalized = normalizeError(error);
        output.push({
          index,
          type: action.type,
          started_at: startedAt,
          duration_ms: Date.now() - started,
          status: "failed",
          error: {
            code:
              action.type === "wait_for" ? "ACTION_TIMEOUT" : "ACTION_ERROR",
            message: normalized.message,
            details: { action_index: index, action_type: action.type },
          },
        });
        break;
      }
    }
    return output;
  }
  private async captureScreenshot(
    page: Page,
    requestId: string,
    option: NonNullable<NonNullable<RunRequest["capture"]>["screenshot"]>,
  ): Promise<ArtifactReference> {
    const config = typeof option === "boolean" ? {} : option;
    const format = config.format ?? "png";
    const bytes = config.selector
      ? await page.locator(config.selector).screenshot({ type: format })
      : await page.screenshot({
          type: format,
          fullPage: config.full_page ?? false,
        });
    return this.options.artifacts.put(
      requestId,
      "screenshot",
      format,
      bytes,
      `image/${format}`,
    );
  }
}

async function executeAction(
  page: Page,
  action: Action,
  save: (
    name: string,
    bytes: Buffer,
    mime: string,
    ext: string,
  ) => Promise<void>,
): Promise<void> {
  switch (action.type) {
    case "navigate":
      await page.goto(action.url, optionTimeout(action.timeout));
      break;
    case "click":
      await page.locator(action.selector).click(optionTimeout(action.timeout));
      break;
    case "fill":
      await page
        .locator(action.selector)
        .fill(action.value, optionTimeout(action.timeout));
      break;
    case "press":
      if (action.selector)
        await page
          .locator(action.selector)
          .press(action.key, optionTimeout(action.timeout));
      else await page.keyboard.press(action.key);
      break;
    case "wait":
      await page.waitForTimeout(action.duration_ms);
      break;
    case "wait_for":
      await page.locator(action.selector).waitFor({
        ...(action.state ? { state: action.state } : {}),
        ...(action.timeout !== undefined ? { timeout: action.timeout } : {}),
      });
      break;
    case "scroll":
      if (action.selector)
        await page.locator(action.selector).scrollIntoViewIfNeeded();
      else await page.mouse.wheel(action.x ?? 0, action.y ?? 500);
      break;
    case "select":
      await page.locator(action.selector).selectOption(action.value);
      break;
    case "hover":
      await page.locator(action.selector).hover(optionTimeout(action.timeout));
      break;
    case "screenshot": {
      const bytes = action.selector
        ? await page.locator(action.selector).screenshot()
        : await page.screenshot(
            action.full_page === undefined
              ? {}
              : { fullPage: action.full_page },
          );
      await save(action.name ?? "action", bytes, "image/png", "png");
      break;
    }
  }
}
async function extractPage(
  page: Page,
  rules: NonNullable<RunRequest["extract"]>,
): Promise<{ data: Record<string, unknown>; issues: ExtractionIssue[] }> {
  const data: Record<string, unknown> = {};
  const issues: ExtractionIssue[] = [];
  for (const [field, rule] of Object.entries(rules)) {
    try {
      if (typeof rule !== "string" && "type" in rule && rule.type === "list") {
        const roots = page.locator(rule.selector);
        const items: unknown[] = [];
        for (let index = 0; index < (await roots.count()); index += 1) {
          const root = roots.nth(index);
          if (!rule.fields)
            items.push((await root.textContent())?.trim() ?? "");
          else {
            const item: Record<string, unknown> = {};
            for (const [name, child] of Object.entries(rule.fields))
              item[name] = await readLocator(
                root
                  .locator(typeof child === "string" ? child : child.selector)
                  .first(),
                child,
              );
            items.push(item);
          }
        }
        data[field] = items;
      } else {
        const leaf = rule as ExtractionLeaf;
        const selector = typeof leaf === "string" ? leaf : leaf.selector;
        const locator = page.locator(selector).first();
        if ((await locator.count()) === 0) {
          data[field] = null;
          if (typeof leaf === "string" || !leaf.optional)
            issues.push({
              field,
              code: "SELECTOR_NOT_FOUND",
              message: `Selector '${selector}' did not match an element.`,
            });
        } else data[field] = await readLocator(locator, leaf);
      }
    } catch (error) {
      issues.push({
        field,
        code: "PAGE_EXECUTION_ERROR",
        message: error instanceof Error ? error.message : "Extraction failed.",
      });
      data[field] = null;
    }
  }
  return { data, issues };
}
async function readLocator(
  locator: ReturnType<Page["locator"]>,
  rule: string | { attribute?: string; value?: string },
): Promise<string | null> {
  if (typeof rule !== "string" && rule.attribute)
    return locator.getAttribute(rule.attribute);
  if (typeof rule !== "string" && rule.value === "inner_html")
    return locator.innerHTML();
  if (typeof rule !== "string" && rule.value === "outer_html")
    return locator.evaluate((node) => node.outerHTML);
  return (await locator.textContent())?.trim() ?? null;
}
function shapeHeaders(request: RunRequest): Record<string, string> {
  const output = {
    ...(request.headers ?? {}),
    ...(request.request?.headers ?? {}),
  };
  for (const key of request.request?.remove_headers ?? [])
    for (const actual of Object.keys(output))
      if (actual.toLowerCase() === key.toLowerCase()) delete output[actual];
  return output;
}
function safePostData(request: Request): unknown {
  try {
    return request.postDataJSON();
  } catch {
    return request.postData();
  }
}
async function safeResponseBody(response: Response): Promise<unknown> {
  try {
    const body = await response.body();
    if (body.length > PLATFORM_LIMITS.maxCaptureBodyBytes)
      return `[TRUNCATED:${body.length}]`;
    const contentType = (await response.allHeaders())["content-type"] ?? "";
    return contentType.includes("json")
      ? JSON.parse(body.toString("utf8"))
      : body.toString("utf8");
  } catch {
    return undefined;
  }
}
function validateCapturedContracts(
  request: RunRequest,
  state: CaptureState,
): ContractResult[] {
  const output: ContractResult[] = [];
  for (const rule of request.validate?.responses ?? [])
    for (const [url, body] of state.responseBodies)
      if (firstMatchingRule([{ url: rule.url }], url))
        output.push(validateContract(url, body, rule.schema));
  return output;
}
function normalizeBrowserError(error: unknown): WebProbeError {
  if (error instanceof WebProbeError) return error;
  const message =
    error instanceof Error ? error.message : "Browser execution failed.";
  if (/Timeout/i.test(message))
    return new WebProbeError(
      "NAVIGATION_TIMEOUT",
      "Browser navigation exceeded its timeout.",
      504,
      undefined,
      { cause: error },
    );
  if (/Target page, context or browser has been closed/i.test(message))
    return new WebProbeError(
      "BROWSER_CRASH",
      "The browser process became unavailable.",
      500,
      undefined,
      { cause: error },
    );
  return new WebProbeError("NAVIGATION_ERROR", message, 502, undefined, {
    cause: error,
  });
}
async function artifactFromPath(
  store: ArtifactStore,
  runId: string,
  path: string,
  type: "trace",
  extension: string,
  mime: string,
): Promise<ArtifactReference> {
  const content = await readFile(path);
  return store.put(runId, type, extension, content, mime);
}
function optionTimeout(timeout: number | undefined): { timeout?: number } {
  return timeout === undefined ? {} : { timeout };
}
async function applyNetworkProfile(
  context: BrowserContext,
  page: Page,
  profile: RunRequest["network"],
): Promise<void> {
  if (!profile) return;
  const values =
    typeof profile === "string"
      ? (
          {
            offline: { offline: true, latency: 0, download: -1, upload: -1 },
            "slow-3g": {
              offline: false,
              latency: 400,
              download: 50_000,
              upload: 50_000,
            },
            "fast-3g": {
              offline: false,
              latency: 150,
              download: 200_000,
              upload: 100_000,
            },
            "4g": {
              offline: false,
              latency: 40,
              download: 500_000,
              upload: 250_000,
            },
          } as const
        )[profile]
      : {
          offline: false,
          latency: profile.latency_ms,
          download: profile.download_kbps * 125,
          upload: profile.upload_kbps * 125,
        };
  const session = await context.newCDPSession(page);
  await session.send("Network.enable");
  await session.send("Network.emulateNetworkConditions", {
    offline: values.offline,
    latency: values.latency,
    downloadThroughput: values.download,
    uploadThroughput: values.upload,
  });
}
