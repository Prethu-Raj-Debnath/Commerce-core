import { sql } from "drizzle-orm";

import { db } from "@/lib/db/client";

/**
 * Truncate every table between tests. CASCADE follows FKs, so a single
 * statement suffices regardless of dependency order.
 *
 * Uses the worker's single `db` pool (pointed at `TEST_DATABASE_URL` by
 * `src/test/setup.ts`) so `TRUNCATE` and test queries share one pool instead
 * of contending across two separate WebSocket/TCP pools.
 */
export async function resetDatabase(): Promise<void> {
  await db.execute(sql`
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
  await db.execute(sql`ALTER SEQUENCE order_number_seq RESTART WITH 1000`);
}
