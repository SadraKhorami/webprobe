import { eq } from "drizzle-orm";
import { createApiKey, hashApiKey, loadConfig } from "@webprobe/core";
import { createDatabase } from "./client.js";
import { apiClients, apiKeys } from "./schema.js";

const config = loadConfig();
const { db, pool } = createDatabase(config.DATABASE_URL);
const generated = config.BOOTSTRAP_API_KEY ? undefined : createApiKey("dev");
const secret = config.BOOTSTRAP_API_KEY ?? generated?.secret;
if (!secret) throw new Error("Unable to create bootstrap credential.");
const [existing] = await db
  .select({ id: apiClients.id })
  .from(apiClients)
  .where(eq(apiClients.name, "Local development"))
  .limit(1);
const clientId =
  existing?.id ??
  (
    await db
      .insert(apiClients)
      .values({ name: "Local development" })
      .returning({ id: apiClients.id })
  )[0]?.id;
if (!clientId) throw new Error("Unable to create bootstrap client.");
await db
  .insert(apiKeys)
  .values({
    clientId,
    prefix: secret.slice(0, 16),
    secretHash: hashApiKey(secret),
  })
  .onConflictDoUpdate({
    target: apiKeys.prefix,
    set: { secretHash: hashApiKey(secret), revokedAt: null },
  });
process.stdout.write(
  `API client provisioned. Store this key now; it is not retained in plaintext:\n${secret}\n`,
);
await pool.end();
