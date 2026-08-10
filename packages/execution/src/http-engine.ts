import { performance } from "node:perf_hooks";
import type { RunRequest, RunResult } from "@webprobe/contracts";
import { PLATFORM_LIMITS } from "@webprobe/contracts";
import {
  type FetchLike,
  normalizeError,
  redactHeaders,
  redactValue,
  UrlPolicy,
  WebProbeError,
} from "@webprobe/core";
import { extractHtml } from "./extraction.js";
import { evaluateAssertions } from "./assertions.js";

export interface HttpEngineOptions {
  urlPolicy: UrlPolicy;
  maxResponseBytes?: number;
  fetch?: FetchLike;
}
export class HttpEngine {
  private readonly fetchImpl: FetchLike;
  private readonly maxResponseBytes: number;
  constructor(private readonly options: HttpEngineOptions) {
    this.fetchImpl = options.fetch ?? fetch;
    this.maxResponseBytes =
      options.maxResponseBytes ?? PLATFORM_LIMITS.maxResponseBytes;
  }
  async execute(requestId: string, request: RunRequest): Promise<RunResult> {
    const start = performance.now();
    let retryCount = 0;
    try {
      let response: Response;
      for (;;) {
        try {
          response = await this.fetchWithSafeRedirects(request);
          if (
            (request.method === undefined || request.method === "GET") &&
            [502, 503, 504].includes(response.status) &&
            retryCount < 2
          ) {
            retryCount += 1;
            await new Promise((resolve) =>
              setTimeout(resolve, 100 * 2 ** retryCount),
            );
            continue;
          }
          break;
        } catch (error) {
          if (
            (request.method === undefined || request.method === "GET") &&
            error instanceof WebProbeError &&
            error.code === "UPSTREAM_NETWORK_ERROR" &&
            retryCount < 2
          ) {
            retryCount += 1;
            await new Promise((resolve) =>
              setTimeout(resolve, 100 * 2 ** retryCount),
            );
            continue;
          }
          throw error;
        }
      }
      const ttfb = performance.now() - start;
      const bytes = await readBounded(response, this.maxResponseBytes);
      const text = new TextDecoder().decode(bytes);
      const contentType = response.headers.get("content-type") ?? "";
      const extracted =
        request.extract && contentType.includes("html")
          ? extractHtml(text, request.extract)
          : { data: {}, issues: [] };
      const data = Object.keys(extracted.data).length
        ? extracted.data
        : contentType.includes("json")
          ? safeJson(text)
          : { body: text };
      const duration = Math.round(performance.now() - start);
      const assertions = await evaluateAssertions(request.assert ?? [], {
        status: response.status,
        url: response.url,
        data:
          typeof data === "object" && data !== null && !Array.isArray(data)
            ? (data as Record<string, unknown>)
            : { value: data },
        durationMs: duration,
        consoleErrors: 0,
        failedRequests: response.ok ? 0 : 1,
      });
      return {
        request_id: requestId,
        execution_status: "completed",
        test_status: assertions.length
          ? assertions.every((item) => item.passed)
            ? "passed"
            : "failed"
          : "not_evaluated",
        engine: "http",
        duration_ms: duration,
        retry_count: retryCount,
        page: {
          status: response.status,
          url: request.url,
          final_url: response.url,
          headers: redactHeaders(
            Object.fromEntries(response.headers.entries()),
          ) as Record<string, string>,
        },
        data: redactValue(data) as Record<string, unknown>,
        ...(extracted.issues.length
          ? { extraction_issues: extracted.issues }
          : {}),
        ...(assertions.length ? { assertions } : {}),
        timings: { ttfb_ms: Math.round(ttfb), total_ms: duration },
      };
    } catch (error) {
      const normalized = normalizeError(error);
      const duration = Math.round(performance.now() - start);
      return {
        request_id: requestId,
        execution_status: "failed",
        test_status: "not_evaluated",
        engine: "http",
        duration_ms: duration,
        retry_count: retryCount,
        timings: { total_ms: duration },
        error: normalized.toPublic(),
      };
    }
  }
  private async fetchWithSafeRedirects(request: RunRequest): Promise<Response> {
    let url = await this.options.urlPolicy.assertAllowed(request.url);
    const headers = shapeHeaders(request);
    const body = makeBody(request, headers);
    const timeout = request.timeout ?? PLATFORM_LIMITS.executionTimeoutMs;
    for (let redirects = 0; redirects <= 10; redirects += 1) {
      let response: Response;
      try {
        response = await this.fetchImpl(url, {
          method: request.method ?? "GET",
          headers,
          ...(body !== undefined ? { body } : {}),
          redirect: "manual",
          signal: AbortSignal.timeout(timeout),
        });
      } catch (error) {
        if (error instanceof WebProbeError) throw error;
        throw new WebProbeError(
          "UPSTREAM_NETWORK_ERROR",
          "The upstream request failed.",
          502,
          { target: url.origin },
          { cause: error },
        );
      }
      if (![301, 302, 303, 307, 308].includes(response.status)) return response;
      const location = response.headers.get("location");
      if (!location) return response;
      url = await this.options.urlPolicy.assertAllowed(
        new URL(location, url).toString(),
      );
    }
    throw new WebProbeError(
      "UPSTREAM_NETWORK_ERROR",
      "The upstream exceeded the redirect limit.",
      502,
    );
  }
}

function shapeHeaders(request: RunRequest): Headers {
  const headers = new Headers(request.headers);
  for (const [key, value] of Object.entries(request.request?.headers ?? {}))
    headers.set(key, value);
  for (const key of request.request?.remove_headers ?? []) headers.delete(key);
  if (request.cookies?.length)
    headers.set(
      "cookie",
      request.cookies
        .map(
          (cookie) =>
            `${encodeURIComponent(cookie.name)}=${encodeURIComponent(cookie.value)}`,
        )
        .join("; "),
    );
  return headers;
}
function makeBody(request: RunRequest, headers: Headers): BodyInit | undefined {
  if (request.form !== undefined) {
    if (!headers.has("content-type"))
      headers.set("content-type", "application/x-www-form-urlencoded");
    return new URLSearchParams(
      Object.fromEntries(
        Object.entries(request.form).map(([key, value]) => [
          key,
          String(value),
        ]),
      ),
    ).toString();
  }
  if (
    request.body === undefined ||
    request.method === "GET" ||
    request.method === undefined
  )
    return undefined;
  if (typeof request.body === "string") return request.body;
  if (!headers.has("content-type"))
    headers.set("content-type", "application/json");
  return JSON.stringify(request.body);
}
async function readBounded(
  response: Response,
  limit: number,
): Promise<Uint8Array> {
  const declared = Number(response.headers.get("content-length") ?? 0);
  if (declared > limit)
    throw new WebProbeError(
      "RESPONSE_TOO_LARGE",
      `Response exceeds ${limit} bytes.`,
      502,
    );
  if (!response.body) return new Uint8Array();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw new WebProbeError(
        "RESPONSE_TOO_LARGE",
        `Response exceeds ${limit} bytes.`,
        502,
      );
    }
    chunks.push(value);
  }
  const output = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return output;
}
function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return { body: text, parse_error: "INVALID_JSON" };
  }
}
