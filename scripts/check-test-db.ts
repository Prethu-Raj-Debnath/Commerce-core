import { sql } from "drizzle-orm";

import { testDb } from "@/lib/db/test-client";

async function checkTestDatabase() {
  await testDb.execute(sql`select 1`);
  console.info("Test database connection succeeded.");
}

checkTestDatabase().catch((error: unknown) => {
  console.error("Test database connection failed.", error);
  process.exitCode = 1;
});
