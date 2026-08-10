import type {
  ApiKeyStore,
  ApiPrincipal,
  AppConfig,
  UrlPolicy,
} from "@webprobe/core";
import type { RunStore } from "@webprobe/database";
import type { HttpEngine, Crawler } from "@webprobe/execution";
import type { BrowserQueuePort } from "@webprobe/queue";
import type { Redis } from "ioredis";
declare module "fastify" {
  interface FastifyRequest {
    principal: ApiPrincipal;
  }
}
export interface ApiDependencies {
  config: AppConfig;
  apiKeys: ApiKeyStore;
  runs: RunStore;
  queue: BrowserQueuePort;
  http: HttpEngine;
  crawler: Crawler;
  targetPolicy: UrlPolicy;
  webhookPolicy: UrlPolicy;
  rateLimitRedis?: Redis;
  ready: () => Promise<{ postgres: boolean; redis: boolean }>;
}
