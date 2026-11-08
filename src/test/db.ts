import { sql } from "drizzle-orm";

import { testDb } from "@/lib/db/test-client";

/**
 * Truncate every table between tests. CASCADE follows FKs, so a single
 * statement suffices regardless of dependency order.
 */
export async function resetDatabase(): Promise<void> {
  await testDb.execute(sql`
    TRUNCATE TABLE
      stripe_events,
      payments,
      order_items,
      orders,
      homepage_featured_collections,
      homepage_content,
      cart_items,
      carts,
      variant_option_values,
      product_option_values,
      product_options,
      inventory,
      variants,
      product_images,
      collection_products,
      collections,
      product_categories,
      products,
      categories,
      account,
      session,
      verification,
      users
    RESTART IDENTITY CASCADE
  `);

  // Standalone sequences are not covered by RESTART IDENTITY.
  await testDb.execute(sql`ALTER SEQUENCE order_number_seq RESTART WITH 1000`);
}
