/**
 * Inventory module (DEC-014, DEC-018).
 *
 * Owns stock levels per variant. Per `modules.md`, Inventory depends on
 * nothing — it validates only the variant IDs it is given and never calls
 * Catalog.
 *
 * Rows are materialised lazily on first write. A variant with no `inventory`
 * row is simply "quantity 0", so creating a variant does not force Catalog to
 * reach into Inventory's table (this is what keeps the documented module graph
 * intact — Catalog does not depend on Inventory).
 */
import { and, eq, sql } from "drizzle-orm";

import { BadRequestError, InvariantError, NotFoundError } from "@/lib/api/errors";
import { db } from "@/lib/db/client";
import { isForeignKeyViolation } from "@/lib/db/errors";
import { inventory } from "@/lib/db/schema";

export type StockLevel = {
  quantity: number;
  lowStockThreshold: number;
};

export function isLowStock(quantity: number, lowStockThreshold: number): boolean {
  return quantity <= lowStockThreshold;
}

function assertQuantity(quantity: number): void {
  if (!Number.isInteger(quantity) || quantity < 0) {
    throw new BadRequestError("Quantity must be a non-negative integer.");
  }
}

export async function getStock(variantId: string): Promise<StockLevel> {
  const [row] = await db
    .select()
    .from(inventory)
    .where(eq(inventory.variant_id, variantId))
    .limit(1);

  return {
    quantity: row?.quantity ?? 0,
    lowStockThreshold: row?.low_stock_threshold ?? 0,
  };
}

export async function setQuantity(
  variantId: string,
  quantity: number,
): Promise<StockLevel> {
  assertQuantity(quantity);

  try {
    const [row] = await db
      .insert(inventory)
      .values({ variant_id: variantId, quantity })
      .onConflictDoUpdate({
        target: inventory.variant_id,
        set: { quantity, updated_at: new Date() },
      })
      .returning();

    return { quantity: row.quantity, lowStockThreshold: row.low_stock_threshold };
  } catch (error) {
    if (isForeignKeyViolation(error)) {
      throw new NotFoundError("Variant not found.");
    }
    throw error;
  }
}

export async function setLowStockThreshold(
  variantId: string,
  lowStockThreshold: number,
): Promise<StockLevel> {
  assertQuantity(lowStockThreshold);

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(inventory)
      .where(eq(inventory.variant_id, variantId))
      .limit(1);

    if (existing) {
      const [row] = await tx
        .update(inventory)
        .set({ low_stock_threshold: lowStockThreshold, updated_at: new Date() })
        .where(eq(inventory.variant_id, variantId))
        .returning();
      return { quantity: row.quantity, lowStockThreshold: row.low_stock_threshold };
    }

    const [row] = await tx
      .insert(inventory)
      .values({ variant_id: variantId, low_stock_threshold: lowStockThreshold })
      .onConflictDoUpdate({
        target: inventory.variant_id,
        set: { low_stock_threshold: lowStockThreshold, updated_at: new Date() },
      })
      .returning();

    return { quantity: row.quantity, lowStockThreshold: row.low_stock_threshold };
  });
}

/**
 * Relative stock change. Race-free for concurrent callers:
 *
 * 1. Ensure a row exists (creating one at 0 if absent). `onConflictDoNothing`
 *    never clobbers an existing quantity, and a concurrent insert waits for the
 *    winner, so two first-time adjustments can't lose each other's delta.
 * 2. Apply the delta in a single UPDATE whose guard (`quantity + delta >= 0`)
 *    is evaluated against the current committed value. Concurrent updates
 *    serialize on the row lock and the row is re-checked after it's acquired,
 *    so stock can never be driven below zero.
 *
 * If the guarded UPDATE matches no row, the only remaining cause is
 * insufficient stock (a missing variant already failed the insert with an FK
 * error).
 */
export async function adjustQuantity(
  variantId: string,
  delta: number,
): Promise<StockLevel> {
  if (!Number.isInteger(delta)) {
    throw new BadRequestError("Delta must be an integer.");
  }

  return db.transaction(async (tx) => {
    try {
      await tx
        .insert(inventory)
        .values({ variant_id: variantId, quantity: 0 })
        .onConflictDoNothing({ target: inventory.variant_id });
    } catch (error) {
      if (isForeignKeyViolation(error)) {
        throw new NotFoundError("Variant not found.");
      }
      throw error;
    }

    const [row] = await tx
      .update(inventory)
      .set({
        quantity: sql`${inventory.quantity} + ${delta}`,
        updated_at: new Date(),
      })
      .where(
        and(
          eq(inventory.variant_id, variantId),
          sql`${inventory.quantity} + ${delta} >= 0`,
        ),
      )
      .returning();

    if (!row) {
      throw new InvariantError("Adjustment would drive stock below zero.", {
        variantId,
        delta,
      });
    }

    return { quantity: row.quantity, lowStockThreshold: row.low_stock_threshold };
  });
}
