import { drizzle } from "drizzle-orm/node-postgres";
import { Pool, type PoolConfig } from "pg";
import * as schema from "./schema";

/**
 * PostgreSQL + Drizzle ORM database client.
 *
 * Schema tables (`users`, `designs`, `design_elements`, `custom_fonts`,
 * `image_assets`, `export_jobs`) are defined in `src/db/schema.ts` per
 * `specs/001-certificate-design-export/data-model.md`.
 * Datasets are ephemeral / in-memory only and are never persisted here.
 */

const globalForDb = globalThis as unknown as {
  __certificatPgPool?: Pool;
};

/**
 * Returns the configured `DATABASE_URL` environment variable or throws a
 * descriptive error when it is not set.
 */
export function getDatabaseUrl(): string {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) {
    throw new Error(
      "DATABASE_URL environment variable is not set. Copy .env.example to .env and configure your PostgreSQL connection string.",
    );
  }
  return url;
}

function createPool(): Pool {
  const maxConnections = Number.parseInt(
    process.env.DATABASE_POOL_MAX ?? "10",
    10,
  );

  const config: PoolConfig = {
    connectionString: process.env.DATABASE_URL,
    max: Number.isNaN(maxConnections) ? 10 : maxConnections,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    ...(process.env.DATABASE_SSL === "true"
      ? { ssl: { rejectUnauthorized: false } }
      : {}),
  };

  return new Pool(config);
}

/**
 * Shared PostgreSQL connection pool.
 * Cached on `globalThis` in development to avoid exhausting connections
 * across Next.js Hot Module Replacement (HMR) reloads.
 */
export const pool: Pool = globalForDb.__certificatPgPool ?? createPool();

if (process.env.NODE_ENV !== "production") {
  globalForDb.__certificatPgPool = pool;
}

/**
 * Drizzle ORM client bound to the shared PostgreSQL pool.
 */
export const db = drizzle(pool, { schema });

export type Database = typeof db;

/**
 * Verifies database connectivity by executing a lightweight `SELECT 1` probe.
 */
export async function checkDatabaseConnection(): Promise<boolean> {
  getDatabaseUrl();
  const client = await pool.connect();
  try {
    await client.query("SELECT 1");
    return true;
  } finally {
    client.release();
  }
}
