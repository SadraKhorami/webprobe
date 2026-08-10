import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { buildApp } from "./app.js";
import { hashApiKey, loadConfig, UrlPolicy } from "@webprobe/core";
import { MemoryApiKeyStore, MemoryRunStore } from "@webprobe/database";
import { Crawler, HttpEngine } from "@webprobe/execution";
import { MemoryBrowserQueue } from "@webprobe/queue";

const secret = "wp_dev_openapi_generation";
const policy = new UrlPolicy(false);
const app = await buildApp({
  config: loadConfig({ NODE_ENV: "test" }),
  apiKeys: new MemoryApiKeyStore([
    {
      clientId: "00000000-0000-0000-0000-000000000000",
      keyId: "openapi",
      name: "generator",
      prefix: secret.slice(0, 16),
      secretHash: hashApiKey(secret),
      revokedAt: null,
    },
  ]),
  runs: new MemoryRunStore(),
  queue: new MemoryBrowserQueue(),
  http: new HttpEngine({ urlPolicy: policy }),
  crawler: new Crawler(policy),
  targetPolicy: policy,
  webhookPolicy: policy,
  ready: async () => ({ postgres: true, redis: true }),
});
await app.ready();
const output = resolve("docs/public/openapi.json");
await mkdir(resolve("docs/public"), { recursive: true });
await writeFile(output, JSON.stringify(app.swagger(), null, 2));
await app.close();
process.stdout.write(`Generated ${output}\n`);
