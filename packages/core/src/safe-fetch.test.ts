import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { createSafeFetch } from "./safe-fetch.js";
import { UrlPolicy, type ResolvedAddress } from "./url-policy.js";

class PinnedTestPolicy extends UrlPolicy {
  constructor() {
    super(false);
  }
  override async assertAllowed(value: string): Promise<URL> {
    return new URL(value);
  }
  override async resolveHostname(): Promise<ResolvedAddress[]> {
    return [{ address: "127.0.0.1", family: 4 }];
  }
}

let server: http.Server | undefined;
afterEach(async () => {
  if (server)
    await new Promise<void>((resolve) => server!.close(() => resolve()));
});

describe("safe fetch DNS pinning", () => {
  it("connects to the exact address returned by the validating lookup", async () => {
    server = http.createServer((_request, response) => response.end("pinned"));
    await new Promise<void>((resolve) =>
      server!.listen(0, "127.0.0.1", resolve),
    );
    const port = (server.address() as AddressInfo).port;
    const transport = createSafeFetch(new PinnedTestPolicy());
    const response = await transport.fetch(
      `http://public-name.invalid:${port}`,
    );
    expect(await response.text()).toBe("pinned");
    await transport.close();
  });
});
