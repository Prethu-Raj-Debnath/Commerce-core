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
import type { DbExecutor } from "@/lib/db/types";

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

  try {
    return await db.transaction(async (tx) => {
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
  } catch (error) {
    if (isForeignKeyViolation(error)) {
      throw new NotFoundError("Variant not found.");
    }
    throw error;
  }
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

type ReservationLine = {
  variantId: string;
  quantity: number;
};

/**
 * Validate, merge duplicate variants, and sort ascending by variant id.
 *
 * Ascending variant-id order is the deadlock guarantee from
 * `docs/architecture/checkout-flow.md`: every path that touches inventory rows
 * acquires them in the same order, so overlapping checkouts cannot form a
 * lock cycle.
 */
function normalizeReservationLines(
  lines: ReservationLine[],
): ReservationLine[] {
  const merged = new Map<string, number>();

  for (const line of lines) {
    if (!Number.isInteger(line.quantity) || line.quantity <= 0) {
      throw new BadRequestError("Quantity must be a positive integer.");
    }
    merged.set(
      line.variantId,
      (merged.get(line.variantId) ?? 0) + line.quantity,
    );
  }

  return [...merged]
    .map(([variantId, quantity]) => ({ variantId, quantity }))
    .sort((a, b) =>
      a.variantId < b.variantId ? -1 : a.variantId > b.variantId ? 1 : 0,
    );
}

/**
 * Reserve stock by decrementing each variant once, inside the caller's
 * transaction. Never opens a transaction and never catches errors — call it
 * from `db.transaction` (Checkout T1) so a later failure rolls all
 * decrements back together with the order.
 *
 * The guard lives in the UPDATE (`quantity >= n`), so concurrent reservations
 * cannot oversell. A missing inventory row matches no row and therefore means
 * zero stock.
 */
export async function reserveStock(
  executor: DbExecutor,
  lines: ReservationLine[],
): Promise<void> {
  for (const line of normalizeReservationLines(lines)) {
    const [row] = await executor
      .update(inventory)
      .set({
        quantity: sql`${inventory.quantity} - ${line.quantity}`,
        updated_at: new Date(),
      })
      .where(
        and(
          eq(inventory.variant_id, line.variantId),
          sql`${inventory.quantity} >= ${line.quantity}`,
        ),
      )
      .returning({ variantId: inventory.variant_id });

    if (!row) {
      throw new InvariantError("Insufficient stock.", {
        variantId: line.variantId,
        quantity: line.quantity,
      });
    }
  }
}

/**
 * Release previously reserved stock by incrementing each variant once, inside
 * the caller's transaction. Never opens a transaction and never catches
 * errors — call it only from the successful cancellation transition so the
 * release commits atomically with the status change.
 *
 * A missing inventory row is a broken reservation invariant (a reserved
 * variant always has an inventory row), so it throws rather than inserting.
 */
export async function releaseStock(
  executor: DbExecutor,
  lines: ReservationLine[],
): Promise<void> {
  for (const line of normalizeReservationLines(lines)) {
    const [row] = await executor
      .update(inventory)
      .set({
        quantity: sql`${inventory.quantity} + ${line.quantity}`,
        updated_at: new Date(),
      })
      .where(eq(inventory.variant_id, line.variantId))
      .returning({ variantId: inventory.variant_id });

    if (!row) {
      throw new InvariantError("Released variant has no inventory row.", {
        variantId: line.variantId,
        quantity: line.quantity,
      });
    }
  }
}
