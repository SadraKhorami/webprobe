import { migrate } from "drizzle-orm/node-postgres/migrator";
import { loadConfig } from "@webprobe/core";
import { createDatabase } from "./client.js";
const config = loadConfig();
const { db, pool } = createDatabase(config.DATABASE_URL);
await migrate(db, { migrationsFolder: "./drizzle" });
await pool.end();
process.stdout.write("Database migrations applied.\n");
