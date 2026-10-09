import { and, eq, isNull } from "drizzle-orm";

import { products } from "@/lib/db/schema";

/**
 * The single definition of "purchasable" (DEC-015): published, not disabled,
 * not soft-deleted. Used by storefront reads, admin lists, and sitemap
 * generation so the three-way check is never partially reimplemented.
 */
export function purchasableCondition() {
  return and(
    eq(products.status, "published"),
    eq(products.is_disabled, false),
    isNull(products.deleted_at),
  );
}
