import { z } from "zod";

const ConfigSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  HOST: z.string().default("127.0.0.1"),
  PORT: z.coerce.number().int().min(1).max(65_535).default(3100),
  DATABASE_URL: z
    .string()
    .url()
    .default("postgresql://postgres:postgres@127.0.0.1:5432/webprobe"),
  REDIS_URL: z.string().url().default("redis://127.0.0.1:6379"),
  ARTIFACT_ROOT: z.string().default("./artifacts"),
  BOOTSTRAP_API_KEY: z.string().min(16).optional(),
  WEBHOOK_SIGNING_SECRET: z.string().min(16).default("development-only-secret"),
  ALLOW_PRIVATE_NETWORKS: z
    .string()
    .default("false")
    .transform((value) => value === "true"),
  HTTP_CONCURRENCY: z.coerce.number().int().positive().default(100),
  BROWSER_CONCURRENCY: z.coerce.number().int().positive().default(4),
});

export type AppConfig = z.infer<typeof ConfigSchema>;
export function loadConfig(
  environment: NodeJS.ProcessEnv = process.env,
): AppConfig {
  return ConfigSchema.parse(environment);
}
