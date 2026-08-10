import { describe, expect, it, vi } from "vitest";
import { WebProbeError, UrlPolicy } from "@webprobe/core";
import { Crawler } from "./crawler.js";

class RedirectPolicy extends UrlPolicy {
  readonly checked: string[] = [];
  constructor() {
    super(false);
  }
  override async assertAllowed(value: string): Promise<URL> {
    this.checked.push(value);
    if (new URL(value).hostname === "127.0.0.1")
      throw new WebProbeError("TARGET_NOT_ALLOWED", "blocked", 403);
    return new URL(value);
  }
}

class AllowPolicy extends UrlPolicy {
  constructor() {
    super(false);
  }
  override async assertAllowed(value: string): Promise<URL> {
    return new URL(value);
  }
}

describe("crawler redirect security", () => {
  it("revalidates every redirect before a second network request", async () => {
    const policy = new RedirectPolicy();
    const fetchMock = vi.fn(
      async () =>
        new Response(null, {
          status: 302,
          headers: { location: "http://127.0.0.1/admin" },
        }),
    );
    const result = await new Crawler(policy, fetchMock).execute(
      "run_redirect",
      { url: "https://public.example", crawl: { max_pages: 1 } },
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(policy.checked).toEqual([
      "https://public.example",
      "http://127.0.0.1/admin",
    ]);
    expect(result.crawl?.results).toEqual([{ url: "https://public.example" }]);
  });

  it("uses the final redirected origin for same-origin traversal", async () => {
    const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = input.toString();
      if (url === "https://example.com/" && init?.method === "GET")
        return new Response(null, {
          status: 302,
          headers: { location: "https://www.example.com/" },
        });
      if (url === "https://www.example.com/" && init?.method === "GET")
        return new Response('<a href="/about">About</a>');
      if (url === "https://www.example.com/about" && init?.method === "HEAD")
        return new Response(null, { status: 200 });
      if (url === "https://www.example.com/about" && init?.method === "GET")
        return new Response("<title>About</title>");
      throw new Error(`Unexpected request: ${init?.method} ${url}`);
    });

    const result = await new Crawler(new AllowPolicy(), fetchMock).execute(
      "run_origin",
      {
        url: "https://example.com/",
        timeout: 1_000,
        crawl: { depth: 1, max_pages: 2, same_origin: true },
      },
    );

    expect(result.crawl?.results.map(({ url }) => url)).toEqual([
      "https://www.example.com/",
      "https://www.example.com/about",
    ]);
  });

  it("enforces one deadline across the complete crawl", async () => {
    const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
      if (init?.method === "GET")
        return new Response('<a href="/slow">Slow</a>');
      return new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener("abort", () =>
          reject(init.signal?.reason),
        );
      });
    });
    const started = Date.now();

    const result = await new Crawler(new AllowPolicy(), fetchMock).execute(
      "run_deadline",
      {
        url: "https://example.com/",
        timeout: 40,
        crawl: { depth: 2, max_pages: 10 },
      },
    );

    expect(Date.now() - started).toBeLessThan(250);
    expect(result.duration_ms).toBeLessThan(250);
    expect(result.crawl?.pages).toBe(1);
  });

  it("confirms rejected HEAD requests with a minimal GET", async () => {
    const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = input.toString();
      if (url === "https://example.com/" && init?.method === "GET")
        return new Response(
          '<a href="https://service.example/resource">Link</a>',
        );
      if (init?.method === "HEAD") return new Response(null, { status: 405 });
      if (url === "https://service.example/resource" && init?.method === "GET")
        return new Response("available", { status: 200 });
      throw new Error(`Unexpected request: ${init?.method} ${url}`);
    });

    const result = await new Crawler(new AllowPolicy(), fetchMock).execute(
      "run_head_fallback",
      {
        url: "https://example.com/",
        timeout: 1_000,
        crawl: { depth: 0, max_pages: 1 },
      },
    );

    expect(result.crawl?.broken_links).toEqual([]);
    const fallback = fetchMock.mock.calls.find(
      ([input, init]) =>
        input.toString() === "https://service.example/resource" &&
        init?.method === "GET",
    );
    expect(new Headers(fallback?.[1]?.headers).get("range")).toBe("bytes=0-0");
  });
});
