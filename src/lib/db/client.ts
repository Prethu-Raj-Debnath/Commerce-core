import { createDatabaseClient } from "./driver";

// DEC-026, DEC-058: uses transactional `@neondatabase/serverless` Pool on
// `*.neon.tech` endpoints and standard TCP `pg.Pool` on non-Neon PostgreSQL
// hosts (CI service containers / local Docker).
const connectionString = process.env.NEON_DATABASE_URL?.trim();

if (!connectionString) {
  throw new Error("NEON_DATABASE_URL is not configured.");
}

export const db = createDatabaseClient(connectionString, {
  connectionTimeoutMillis: 15_000,
});
