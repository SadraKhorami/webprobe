import http from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { UrlPolicy } from "@webprobe/core";
import { SafeEgressProxy } from "./egress-proxy.js";

let proxy: SafeEgressProxy | undefined;
afterEach(async () => proxy?.close());

describe("browser egress proxy", () => {
  it("blocks direct browser-proxy requests to private addresses", async () => {
    proxy = new SafeEgressProxy(new UrlPolicy(false));
    const proxyUrl = new URL(await proxy.start());
    const status = await new Promise<number>((resolve, reject) => {
      const request = http.request(
        {
          hostname: proxyUrl.hostname,
          port: proxyUrl.port,
          path: "http://127.0.0.1/private",
          headers: { host: "127.0.0.1" },
        },
        (response) => {
          response.resume();
          resolve(response.statusCode ?? 0);
        },
      );
      request.on("error", reject);
      request.end();
    });
    expect(status).toBe(403);
  });
});
