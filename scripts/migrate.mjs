import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";

const { Pool } = pg;

const databaseUrl = process.env.DATABASE_URL?.trim();
if (!databaseUrl) {
  console.error("[migrate] DATABASE_URL is not set.");
  process.exit(1);
}

const migrationsFolder = path.resolve(
  process.cwd(),
  process.env.DRIZZLE_MIGRATIONS_DIR ?? "drizzle",
);

const pool = new Pool({
  connectionString: databaseUrl,
  max: 1,
  connectionTimeoutMillis: 5_000,
  ...(process.env.DATABASE_SSL === "true"
    ? { ssl: { rejectUnauthorized: false } }
    : {}),
});

const maxAttempts = 10;

try {
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const db = drizzle(pool);
      await migrate(db, { migrationsFolder });
      console.log("[migrate] Database migrations applied.");
      break;
    } catch (error) {
      if (attempt === maxAttempts) {
        throw error;
      }
      console.warn(
        `[migrate] Attempt ${attempt}/${maxAttempts} failed; retrying in 2s...`,
      );
      await delay(2_000);
    }
  }
} finally {
  await pool.end();
}
