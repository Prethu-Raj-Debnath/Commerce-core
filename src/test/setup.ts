import { config } from "dotenv";

import { assertSafeTestDatabaseConfig } from "./db-identity";

if (process.env.CI !== "true") {
  config({ path: ".env.local" });
}

// Point the application's DB client at the test branch for the whole run, so
// services that import `@/lib/db/client` (they all do) hit test data, never
// the development or production database.
const testUrl = process.env.TEST_DATABASE_URL;
const devUrl = process.env.NEON_DATABASE_URL;

// Fails closed unless both URLs are configured, identifiable, and resolve to
// different databases (Neon pooled/direct endpoints of the same branch are
// recognized as the same database). See src/test/db-identity.ts.
assertSafeTestDatabaseConfig(devUrl, testUrl);

process.env.NEON_DATABASE_URL = testUrl;
