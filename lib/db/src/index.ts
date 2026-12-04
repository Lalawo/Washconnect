import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema";

const { Pool } = pg;

if (!process.env.DATABASE_URL) {
  throw new Error(
    "DATABASE_URL must be set. Did you forget to provision a database?",
  );
}

const positiveInt = (value: string | undefined, fallback: number) => {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
};

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: positiveInt(process.env.DB_POOL_MAX, 10),
  idleTimeoutMillis: positiveInt(process.env.DB_POOL_IDLE_TIMEOUT_MS, 30_000),
  connectionTimeoutMillis: positiveInt(process.env.DB_POOL_CONNECTION_TIMEOUT_MS, 10_000),
  application_name: process.env.DB_APPLICATION_NAME || "washconnect-api",
});

// An idle client can error when the server restarts or the network drops.
// Without a listener this would crash the process.
pool.on("error", (error) => {
  console.error("[db] idle client error", error.message);
});
export const db = drizzle(pool, { schema });

export * from "./schema";
