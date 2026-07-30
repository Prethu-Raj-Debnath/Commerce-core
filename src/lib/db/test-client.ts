import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";

import * as schema from "./schema";

const connectionString = process.env.TEST_DATABASE_URL;

if (!connectionString) {
  throw new Error(
    "TEST_DATABASE_URL is not configured. Use a dedicated Neon test branch.",
  );
}

export const testDb = drizzle({
  client: neon(connectionString),
  schema,
});
