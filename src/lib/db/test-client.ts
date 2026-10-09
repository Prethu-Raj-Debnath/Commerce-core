import { Pool } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";

import * as schema from "./schema";

// DEC-026: transactional driver so integration tests can wrap each case in a
// rolled-back transaction. Uses a dedicated Neon branch (TEST_DATABASE_URL).
const connectionString = process.env.TEST_DATABASE_URL;

if (!connectionString) {
  throw new Error(
    "TEST_DATABASE_URL is not configured. Use a dedicated Neon test branch.",
  );
}

const pool = new Pool({ connectionString });

export const testDb = drizzle({ client: pool, schema });
