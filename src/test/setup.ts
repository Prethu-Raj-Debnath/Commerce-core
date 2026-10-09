import { config } from "dotenv";

config({ path: ".env.local" });

// Point the application's DB client at the test branch for the whole run, so
// services that import `@/lib/db/client` (they all do) hit test data, never
// the development or production database.
const testUrl = process.env.TEST_DATABASE_URL;
const devUrl = process.env.NEON_DATABASE_URL;

if (!testUrl) {
  throw new Error(
    "TEST_DATABASE_URL is not set. Integration tests need a dedicated Neon branch.",
  );
}

if (devUrl && testUrl === devUrl) {
  throw new Error(
    "TEST_DATABASE_URL must not equal NEON_DATABASE_URL — refusing to run tests against the development database.",
  );
}

process.env.NEON_DATABASE_URL = testUrl;
