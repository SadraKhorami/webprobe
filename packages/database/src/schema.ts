import {
  bigint,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type { RunRequest, RunResult } from "@webprobe/contracts";

export const clientStatus = pgEnum("client_status", ["active", "suspended"]);
export const runStatus = pgEnum("run_status", [
  "queued",
  "assigned",
  "running",
  "completed",
  "failed",
  "cancelled",
  "expired",
]);
export const runMode = pgEnum("run_mode", ["sync", "async"]);

export const apiClients = pgTable("api_clients", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  status: clientStatus("status").notNull().default("active"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});
export const apiKeys = pgTable(
  "api_keys",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clientId: uuid("client_id")
      .notNull()
      .references(() => apiClients.id),
    prefix: text("prefix").notNull(),
    secretHash: text("secret_hash").notNull(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [uniqueIndex("api_keys_prefix_idx").on(table.prefix)],
);
export const runs = pgTable(
  "runs",
  {
    id: text("id").primaryKey(),
    jobId: text("job_id").unique(),
    clientId: uuid("client_id")
      .notNull()
      .references(() => apiClients.id),
    mode: runMode("mode").notNull(),
    status: runStatus("status").notNull(),
    url: text("url").notNull(),
    browserEngine: text("browser_engine"),
    idempotencyKey: text("idempotency_key"),
    requestPayload: jsonb("request_payload").$type<RunRequest>().notNull(),
    result: jsonb("result").$type<RunResult>(),
    errorCode: text("error_code"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    durationMs: integer("duration_ms"),
  },
  (table) => [
    index("runs_client_created_idx").on(table.clientId, table.createdAt),
    uniqueIndex("runs_idempotency_idx").on(
      table.clientId,
      table.idempotencyKey,
    ),
  ],
);
export const runAttempts = pgTable(
  "run_attempts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    runId: text("run_id")
      .notNull()
      .references(() => runs.id),
    attempt: integer("attempt").notNull(),
    workerId: text("worker_id"),
    status: runStatus("status").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    errorCode: text("error_code"),
  },
  (table) => [
    uniqueIndex("attempt_run_number_idx").on(table.runId, table.attempt),
  ],
);
export const runActions = pgTable("run_actions", {
  id: uuid("id").primaryKey().defaultRandom(),
  runId: text("run_id")
    .notNull()
    .references(() => runs.id),
  actionIndex: integer("action_index").notNull(),
  type: text("type").notNull(),
  status: text("status").notNull(),
  durationMs: integer("duration_ms").notNull(),
  error: jsonb("error"),
});
export const artifacts = pgTable("artifacts", {
  id: text("id").primaryKey(),
  runId: text("run_id")
    .notNull()
    .references(() => runs.id),
  type: text("type").notNull(),
  storageKey: text("storage_key").notNull(),
  mimeType: text("mime_type").notNull(),
  size: bigint("size", { mode: "number" }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});
export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clientId: uuid("client_id")
      .notNull()
      .references(() => apiClients.id),
    name: text("name").notNull(),
    state: jsonb("state").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("sessions_owner_name_idx").on(table.clientId, table.name),
  ],
);
export const usageRecords = pgTable(
  "usage_records",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clientId: uuid("client_id")
      .notNull()
      .references(() => apiClients.id),
    runId: text("run_id")
      .notNull()
      .references(() => runs.id),
    engine: text("engine").notNull(),
    durationMs: integer("duration_ms").notNull(),
    artifactBytes: bigint("artifact_bytes", { mode: "number" })
      .notNull()
      .default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [uniqueIndex("usage_run_idx").on(table.runId)],
);
export const webhookDeliveries = pgTable("webhook_deliveries", {
  id: uuid("id").primaryKey().defaultRandom(),
  runId: text("run_id")
    .notNull()
    .references(() => runs.id),
  url: text("url").notNull(),
  attempt: integer("attempt").notNull(),
  statusCode: integer("status_code"),
  error: text("error"),
  deliveredAt: timestamp("delivered_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});
