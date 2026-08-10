import * as cheerio from "cheerio";
import type { CrawlResult, RunRequest, RunResult } from "@webprobe/contracts";
import { PLATFORM_LIMITS } from "@webprobe/contracts";
import { type FetchLike, UrlPolicy, WebProbeError } from "@webprobe/core";

export class Crawler {
  constructor(
    private readonly policy: UrlPolicy,
    private readonly fetchImpl: FetchLike = fetch,
  ) {}
  async execute(requestId: string, request: RunRequest): Promise<RunResult> {
    const started = Date.now();
    const deadline = started + (request.timeout ?? 15_000);
    let crawlOrigin: string | undefined;
    const maxPages = request.crawl?.max_pages ?? 25;
    const maxDepth = request.crawl?.depth ?? 1;
    const sameOrigin = request.crawl?.same_origin ?? true;
    const pending: Array<{ url: string; depth: number }> = [
      { url: request.url, depth: 0 },
    ];
    const visited = new Set<string>();
    const result: CrawlResult = {
      pages: 0,
      results: [],
      broken_links: [],
      failed_assets: [],
    };
    while (pending.length && visited.size < maxPages) {
      if (Date.now() >= deadline) break;
      const current = pending.shift();
      if (!current || visited.has(current.url)) continue;
      visited.add(current.url);
      let pageRecorded = false;
      try {
        const { response, finalUrl } = await this.fetchWithRedirects(
          current.url,
          "GET",
          deadline,
        );
        crawlOrigin ??= new URL(finalUrl).origin;
        const html = await readTextBounded(response);
        const $ = cheerio.load(html);
        const canonical = $('link[rel="canonical"]').attr("href");
        result.results.push({
          url: finalUrl,
          status: response.status,
          title: $("title").text().trim(),
          ...(canonical ? { canonical } : {}),
          h1_count: $("h1").length,
        });
        pageRecorded = true;
        const links = $("a[href]")
          .map((_, node) => $(node).attr("href"))
          .get()
          .map((href) => new URL(href, finalUrl).toString())
          .filter((url) => url.startsWith("http"));
        for (const target of links) {
          const internal = new URL(target).origin === crawlOrigin;
          if (
            current.depth < maxDepth &&
            (!sameOrigin || internal) &&
            !visited.has(target)
          )
            pending.push({ url: target, depth: current.depth + 1 });
          const status = await this.probeStatus(target, deadline);
          if (isBrokenStatus(status))
            result.broken_links.push({
              source: finalUrl,
              target,
              ...(status ? { status } : {}),
              internal,
            });
        }
        for (const node of $(
          "img[src],script[src],link[rel=stylesheet][href]",
        ).toArray()) {
          const attr = node.tagName === "link" ? "href" : "src";
          const value = $(node).attr(attr);
          if (!value) continue;
          const url = new URL(value, finalUrl).toString();
          const status = await this.probeStatus(url, deadline);
          if (isBrokenStatus(status))
            result.failed_assets.push({
              source: finalUrl,
              url,
              ...(status ? { status } : {}),
              type: node.tagName === "link" ? "stylesheet" : node.tagName,
            });
        }
      } catch (error) {
        if (!pageRecorded) result.results.push({ url: current.url });
        if (Date.now() >= deadline || isTimeout(error)) break;
      }
    }
    result.pages = result.results.length;
    const duration = Date.now() - started;
    return {
      request_id: requestId,
      execution_status: "completed",
      test_status:
        result.broken_links.length || result.failed_assets.length
          ? "failed"
          : "passed",
      engine: "crawler",
      duration_ms: duration,
      retry_count: 0,
      crawl: result,
      timings: { total_ms: duration },
    };
  }
  private async probeStatus(url: string, deadline: number): Promise<number> {
    try {
      const { response: head } = await this.fetchWithRedirects(
        url,
        "HEAD",
        deadline,
      );
      if (head.status < 400) return head.status;

      // Some healthy endpoints reject or throttle HEAD. Confirm an error with
      // a minimal GET before classifying a link or asset as broken.
      const { response: get } = await this.fetchWithRedirects(
        url,
        "GET",
        deadline,
        { range: "bytes=0-0" },
      );
      const status = get.status;
      await get.body?.cancel();
      return status;
    } catch (error) {
      if (Date.now() >= deadline || isTimeout(error)) throw error;
      return 0;
    }
  }

  private async fetchWithRedirects(
    initialUrl: string,
    method: "GET" | "HEAD",
    deadline: number,
    headers?: Record<string, string>,
  ): Promise<{ response: Response; finalUrl: string }> {
    let url = (
      await withDeadline(this.policy.assertAllowed(initialUrl), deadline)
    ).toString();
    for (let redirects = 0; redirects <= 10; redirects += 1) {
      const remaining = deadline - Date.now();
      if (remaining <= 0)
        throw new WebProbeError(
          "NAVIGATION_TIMEOUT",
          "Crawler execution exceeded its total timeout.",
          504,
        );
      const response = await this.fetchImpl(url, {
        method,
        ...(headers ? { headers } : {}),
        redirect: "manual",
        signal: AbortSignal.timeout(Math.max(1, remaining)),
      });
      if (![301, 302, 303, 307, 308].includes(response.status)) {
        return { response, finalUrl: url };
      }
      const location = response.headers.get("location");
      if (!location) return { response, finalUrl: url };
      await response.body?.cancel();
      url = (
        await withDeadline(
          this.policy.assertAllowed(new URL(location, url).toString()),
          deadline,
        )
      ).toString();
    }
    throw new WebProbeError(
      "UPSTREAM_NETWORK_ERROR",
      "Crawler target exceeded the redirect limit.",
      502,
    );
  }
}

function isBrokenStatus(status: number): boolean {
  return (
    status === 0 ||
    status === 404 ||
    status === 410 ||
    (status >= 500 && status <= 599)
  );
}

function isTimeout(error: unknown): boolean {
  return (
    (error instanceof WebProbeError && error.code === "NAVIGATION_TIMEOUT") ||
    (error instanceof DOMException && error.name === "TimeoutError")
  );
}

async function withDeadline<T>(operation: Promise<T>, deadline: number) {
  const remaining = deadline - Date.now();
  if (remaining <= 0)
    throw new WebProbeError(
      "NAVIGATION_TIMEOUT",
      "Crawler execution exceeded its total timeout.",
      504,
    );
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      operation,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () =>
            reject(
              new WebProbeError(
                "NAVIGATION_TIMEOUT",
                "Crawler execution exceeded its total timeout.",
                504,
              ),
            ),
          remaining,
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function readTextBounded(response: Response): Promise<string> {
  const declared = Number(response.headers.get("content-length") ?? 0);
  if (declared > PLATFORM_LIMITS.maxResponseBytes)
    throw new WebProbeError(
      "RESPONSE_TOO_LARGE",
      "Crawler page exceeded the response limit.",
      502,
    );
  const reader = response.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let output = "";
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > PLATFORM_LIMITS.maxResponseBytes) {
      await reader.cancel();
      throw new WebProbeError(
        "RESPONSE_TOO_LARGE",
        "Crawler page exceeded the response limit.",
        502,
      );
    }
    output += decoder.decode(value, { stream: true });
  }
  return output + decoder.decode();
}
