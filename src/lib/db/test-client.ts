import { createDatabaseClient } from "./driver";

// DEC-026, DEC-058: transactional test client supporting both dedicated Neon
// test branches and ephemeral TCP PostgreSQL containers in CI.
const connectionString = process.env.TEST_DATABASE_URL?.trim();

if (!connectionString) {
  throw new Error(
    "TEST_DATABASE_URL is not configured. Use a dedicated test database.",
  );
}

export const testDb = createDatabaseClient(connectionString, {
  connectionTimeoutMillis: 15_000,
});
