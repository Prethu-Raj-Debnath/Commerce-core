import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";

import * as schema from "./schema";

// const connectionString = process.env.NEON_DATABASE_URL;
const connectionString = process.env.TEST_DATABASE_URL;

if (!connectionString) {
  throw new Error("NEON_DATABASE_URL is not configured.");
}

export const db = drizzle({
  client: neon(connectionString),
  schema,
});
