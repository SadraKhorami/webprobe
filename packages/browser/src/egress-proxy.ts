import http, { type IncomingMessage, type ServerResponse } from "node:http";
import net from "node:net";
import type { AddressInfo } from "node:net";
import { pipeline } from "node:stream";
import type { Duplex } from "node:stream";
import { PLATFORM_LIMITS } from "@webprobe/contracts";
import { UrlPolicy } from "@webprobe/core";

const HOP_BY_HOP_HEADERS = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "proxy-connection",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
]);

export class SafeEgressProxy {
  private readonly server = http.createServer((request, response) => {
    void this.forwardHttp(request, response);
  });

  constructor(private readonly policy: UrlPolicy) {
    this.server.on("connect", (request, socket, head) => {
      void this.openTunnel(request, socket, head);
    });
  }

  async start(): Promise<string> {
    await new Promise<void>((resolve, reject) => {
      this.server.once("error", reject);
      this.server.listen(0, "127.0.0.1", () => {
        this.server.off("error", reject);
        resolve();
      });
    });
    const address = this.server.address() as AddressInfo;
    return `http://127.0.0.1:${address.port}`;
  }

  async close(): Promise<void> {
    await new Promise<void>((resolve, reject) =>
      this.server.close((error) => (error ? reject(error) : resolve())),
    );
  }

  private async openTunnel(
    request: IncomingMessage,
    client: Duplex,
    head: Buffer,
  ): Promise<void> {
    try {
      const { hostname, port } = parseAuthority(request.url ?? "");
      const addresses = await this.policy.resolveHostname(hostname);
      const selected = addresses[0]!;
      const upstream = net.connect({ host: selected.address, port });
      upstream.setTimeout(PLATFORM_LIMITS.executionTimeoutMs, () =>
        upstream.destroy(),
      );
      upstream.once("connect", () => {
        client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
        if (head.length) upstream.write(head);
        client.pipe(upstream);
        upstream.pipe(client);
      });
      upstream.once("error", () => client.destroy());
      client.once("error", () => upstream.destroy());
    } catch {
      client.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
    }
  }

  private async forwardHttp(
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> {
    try {
      const target = await this.policy.resolveAllowed(request.url ?? "");
      const selected = target.addresses[0]!;
      const headers = Object.fromEntries(
        Object.entries(request.headers).filter(
          ([name, value]) =>
            value !== undefined && !HOP_BY_HOP_HEADERS.has(name.toLowerCase()),
        ),
      );
      const upstream = http.request({
        protocol: "http:",
        hostname: target.url.hostname,
        port: target.url.port || 80,
        path: `${target.url.pathname}${target.url.search}`,
        method: request.method,
        headers,
        lookup: (_hostname, _options, callback) =>
          callback(null, selected.address, selected.family),
        timeout: PLATFORM_LIMITS.executionTimeoutMs,
      });
      upstream.on("response", (upstreamResponse) => {
        const responseHeaders = Object.fromEntries(
          Object.entries(upstreamResponse.headers).filter(
            ([name, value]) =>
              value !== undefined &&
              !HOP_BY_HOP_HEADERS.has(name.toLowerCase()),
          ),
        );
        response.writeHead(upstreamResponse.statusCode ?? 502, responseHeaders);
        let bytes = 0;
        upstreamResponse.on("data", (chunk: Buffer) => {
          bytes += chunk.length;
          if (bytes > PLATFORM_LIMITS.maxResponseBytes)
            upstreamResponse.destroy();
        });
        pipeline(upstreamResponse, response, () => undefined);
      });
      upstream.on("timeout", () => upstream.destroy());
      upstream.on("error", () => {
        if (!response.headersSent) response.writeHead(502);
        response.end();
      });
      pipeline(request, upstream, () => undefined);
    } catch {
      response.writeHead(403, { connection: "close" });
      response.end();
    }
  }
}

function parseAuthority(authority: string): { hostname: string; port: number } {
  const url = new URL(`https://${authority}`);
  const port = Number(url.port || 443);
  if (!Number.isInteger(port) || port < 1 || port > 65_535)
    throw new Error("Invalid port");
  return { hostname: url.hostname, port };
}
