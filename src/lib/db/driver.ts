import { Pool as NeonPool } from "@neondatabase/serverless";
import { drizzle as drizzleNeon } from "drizzle-orm/neon-serverless";
import { drizzle as drizzleNodePg } from "drizzle-orm/node-postgres";
import pg from "pg";

import * as schema from "./schema";

/**
 * True when the connection URL targets a managed Neon endpoint (`*.neon.tech`),
 * which speaks Neon's WebSocket proxy protocol (`@neondatabase/serverless`).
 * Standard PostgreSQL hosts (e.g. GitHub Actions `services: postgres` or local
 * Docker on `localhost:5432`) speak raw TCP wire protocol via `pg` (DEC-058).
 */
export function isNeonConnectionString(connectionString: string): boolean {
  try {
    const hostname = new URL(connectionString).hostname.toLowerCase();
    return hostname === "neon.tech" || hostname.endsWith(".neon.tech");
  } catch {
    return false;
  }
}

export type AppDatabase = ReturnType<typeof drizzleNeon<typeof schema>>;

export function createDatabaseClient(
  connectionString: string,
  options: { connectionTimeoutMillis?: number } = {},
): AppDatabase {
  const timeoutOption =
    options.connectionTimeoutMillis !== undefined
      ? { connectionTimeoutMillis: options.connectionTimeoutMillis }
      : {};

  if (isNeonConnectionString(connectionString)) {
    const pool = new NeonPool({ connectionString, ...timeoutOption });
    pool.on("error", (error: Error) => {
      console.error("Database pool error.", { name: error.name });
    });
    return drizzleNeon({ client: pool, schema });
  }

  const pool = new pg.Pool({ connectionString, ...timeoutOption });
  pool.on("error", (error: Error) => {
    console.error("Database pool error.", { name: error.name });
  });
  return drizzleNodePg({ client: pool, schema }) as unknown as AppDatabase;
}
