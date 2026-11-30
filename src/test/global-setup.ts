/**
 * Runs once before the test run: applies pending migrations to the test
 * branch. Env is loaded dynamically so it is set before the DB client module
 * reads `TEST_DATABASE_URL` at import time.
 */
export default async function globalSetup() {
  if (process.env.CI !== "true") {
    const { config } = await import("dotenv");
    config({ path: ".env.local" });
  }

  // Same guard as src/test/setup.ts, applied before the migration runs — this
  // is the first point that touches the database, so the isolation check must
  // already hold here.
  const { assertSafeTestDatabaseConfig } = await import("./db-identity");
  assertSafeTestDatabaseConfig(
    process.env.NEON_DATABASE_URL,
    process.env.TEST_DATABASE_URL,
  );

  const { isNeonConnectionString } = await import("../lib/db/driver");
  const { testDb } = await import("../lib/db/test-client");

  if (isNeonConnectionString(process.env.TEST_DATABASE_URL!)) {
    const { migrate } = await import("drizzle-orm/neon-serverless/migrator");
    await migrate(testDb, { migrationsFolder: "drizzle" });
  } else {
    const { migrate } = await import("drizzle-orm/node-postgres/migrator");
    await migrate(testDb as unknown as Parameters<typeof migrate>[0], {
      migrationsFolder: "drizzle",
    });
  }
}
