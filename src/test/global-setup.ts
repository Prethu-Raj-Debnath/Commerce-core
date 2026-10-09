/**
 * Runs once before the test run: applies pending migrations to the test
 * branch. Env is loaded dynamically so it is set before the DB client module
 * reads `TEST_DATABASE_URL` at import time.
 */
export default async function globalSetup() {
  const { config } = await import("dotenv");
  config({ path: ".env.local" });

  if (!process.env.TEST_DATABASE_URL) {
    throw new Error(
      "TEST_DATABASE_URL is not set. Integration tests need a dedicated Neon branch.",
    );
  }

  const { migrate } = await import("drizzle-orm/neon-serverless/migrator");
  const { testDb } = await import("../lib/db/test-client");

  await migrate(testDb, { migrationsFolder: "drizzle" });
}
