import { sql } from "drizzle-orm";

import { testDb } from "@/lib/db/test-client";

/**
 * Truncate every table between tests. CASCADE follows FKs, so a single
 * statement suffices regardless of dependency order.
 */
export async function resetDatabase(): Promise<void> {
  await testDb.execute(sql`
    TRUNCATE TABLE
      variant_option_values,
      product_option_values,
      product_options,
      inventory,
      variants,
      product_images,
      product_categories,
      products,
      categories,
      account,
      session,
      verification,
      users
    RESTART IDENTITY CASCADE
  `);
}
