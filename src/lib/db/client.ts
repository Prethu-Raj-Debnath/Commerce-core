import { Pool } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";

import * as schema from "./schema";

// DEC-026: the Neon HTTP driver (`drizzle-orm/neon-http`) cannot run
// transactions, but catalog writes span several tables (product + default
// variant + inventory, see DEC-016). The Pool driver supports
// `db.transaction()` at the cost of a WebSocket connection per pool.
const connectionString = process.env.NEON_DATABASE_URL;

if (!connectionString) {
  throw new Error("NEON_DATABASE_URL is not configured.");
}

const pool = new Pool({ connectionString, connectionTimeoutMillis: 15_000 });

pool.on("error", (error: Error) => {
  console.error("Database pool error.", { name: error.name });
});

export const db = drizzle({ client: pool, schema });
