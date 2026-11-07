/**
 * Admin inventory read model (DEC-014, DEC-030, DEC-040).
 *
 * Inventory rows are lazy: variants without one read as zero stock and zero
 * threshold. This admin projection intentionally excludes soft-deleted
 * products, while retaining both draft and published catalog products.
 */
import { and, asc, eq, ilike, isNull, or, sql } from "drizzle-orm";

import { db } from "@/lib/db/client";
import { inventory, products, variants } from "@/lib/db/schema";
import type { DbExecutor } from "@/lib/db/types";
import { getVariantOptionLabels } from "@/modules/catalog/services/variant-service";
import { isLowStock } from "@/modules/inventory/service";

export type AdminInventoryItem = {
  variantId: string;
  sku: string;
  price: number;
  productId: string;
  productName: string;
  productStatus: "draft" | "published";
  optionLabel: string | null;
  quantity: number;
  lowStockThreshold: number;
  isLowStock: boolean;
};

export async function listAdminInventory(
  executor: DbExecutor = db,
  filter?: { lowStockOnly?: boolean; search?: string },
): Promise<AdminInventoryItem[]> {
  const search = filter?.search?.trim();
  const quantity = sql<number>`coalesce(${inventory.quantity}, 0)`;
  const lowStockThreshold = sql<number>`coalesce(${inventory.low_stock_threshold}, 0)`;

  const rows = await executor
    .select({
      variantId: variants.id,
      sku: variants.sku,
      price: variants.price,
      productId: products.id,
      productName: products.name,
      productStatus: products.status,
      quantity,
      lowStockThreshold,
    })
    .from(variants)
    .innerJoin(products, eq(variants.product_id, products.id))
    .leftJoin(inventory, eq(inventory.variant_id, variants.id))
    .where(
      and(
        isNull(products.deleted_at),
        search
          ? or(
              ilike(variants.sku, `%${search}%`),
              ilike(products.name, `%${search}%`),
            )
          : undefined,
        filter?.lowStockOnly
          ? sql`${quantity} <= ${lowStockThreshold}`
          : undefined,
      ),
    )
    .orderBy(asc(quantity), asc(products.name), asc(variants.sku));

  const labels = await getVariantOptionLabels(
    rows.map((row) => row.variantId),
    executor,
  );

  return rows.map((row) => ({
    ...row,
    productStatus: row.productStatus,
    optionLabel: labels.get(row.variantId) ?? null,
    isLowStock: isLowStock(row.quantity, row.lowStockThreshold),
  }));
}
