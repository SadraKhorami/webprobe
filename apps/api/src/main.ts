import { buildApp } from "./app.js";
import { createSafeFetch, loadConfig, UrlPolicy } from "@webprobe/core";
import {
  createDatabase,
  PostgresApiKeyStore,
  PostgresRunStore,
} from "@webprobe/database";
import { BullBrowserQueue, connectionFromUrl } from "@webprobe/queue";
import { Crawler, HttpEngine } from "@webprobe/execution";
import { Redis } from "ioredis";

const config = loadConfig();
const { pool, db } = createDatabase(config.DATABASE_URL);
const redis = new Redis(config.REDIS_URL, { maxRetriesPerRequest: 1 });
const queue = new BullBrowserQueue(connectionFromUrl(config.REDIS_URL));
const policy = new UrlPolicy(config.ALLOW_PRIVATE_NETWORKS);
const safeTransport = createSafeFetch(policy);
const app = await buildApp({
  config,
  apiKeys: new PostgresApiKeyStore(db),
  runs: new PostgresRunStore(db),
  queue,
  http: new HttpEngine({ urlPolicy: policy, fetch: safeTransport.fetch }),
  crawler: new Crawler(policy, safeTransport.fetch),
  targetPolicy: policy,
  webhookPolicy: new UrlPolicy(false),
  rateLimitRedis: redis,
  ready: async () => {
    const [postgres, redisReady] = await Promise.all([
      pool
        .query("select 1")
        .then(() => true)
        .catch(() => false),
      redis
        .ping()
        .then(() => true)
        .catch(() => false),
    ]);
    return { postgres, redis: redisReady };
  },
});
const shutdown = async () => {
  await app.close();
  await queue.close();
  await safeTransport.close();
  await redis.quit();
  await pool.end();
};
process.on("SIGTERM", () => void shutdown());
process.on("SIGINT", () => void shutdown());
await app.listen({ host: config.HOST, port: config.PORT });
