import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";

import { BadRequestError, InvariantError } from "@/lib/api/errors";
import { db } from "@/lib/db/client";
import { inventory } from "@/lib/db/schema";
import * as categoryService from "@/modules/catalog/services/category-service";
import * as productService from "@/modules/catalog/services/product-service";
import * as variantService from "@/modules/catalog/services/variant-service";
import * as inventoryService from "@/modules/inventory/service";
import {
  concurrently,
  firstRejection,
  fulfilledCount,
} from "@/test/concurrency";
import { resetDatabase } from "@/test/db";

beforeEach(resetDatabase);

let sequence = 0;

async function makeVariant(label = `v${++sequence}`) {
  const category = await categoryService.createCategory({
    name: `Stock ${label}`,
    slug: `stock-${label}`,
  });
  const product = await productService.createProduct({
    name: `Stocked ${label}`,
    slug: `stocked-${label}`,
    categoryIds: [category.id],
  });
  return variantService.createVariant(product.id, {
    sku: `STOCK-${label}`,
    price: 500,
  });
}

async function inventoryRowCount(variantId: string): Promise<number> {
  const rows = await db
    .select()
    .from(inventory)
    .where(eq(inventory.variant_id, variantId));
  return rows.length;
}

describe("inventory reservations", () => {
  it("decrements stock on reserve and restores it on release", async () => {
    const variant = await makeVariant();
    await inventoryService.setQuantity(variant.id, 5);

    await db.transaction(async (tx) => {
      await inventoryService.reserveStock(tx, [
        { variantId: variant.id, quantity: 2 },
      ]);
    });
    expect((await inventoryService.getStock(variant.id)).quantity).toBe(3);

    await db.transaction(async (tx) => {
      await inventoryService.releaseStock(tx, [
        { variantId: variant.id, quantity: 2 },
      ]);
    });
    expect((await inventoryService.getStock(variant.id)).quantity).toBe(5);
  });

  it("reserves multiple lines all-or-nothing inside one transaction", async () => {
    const first = await makeVariant("first");
    const second = await makeVariant("second");
    await inventoryService.setQuantity(first.id, 5);
    await inventoryService.setQuantity(second.id, 1);

    let failure: unknown;
    try {
      await db.transaction(async (tx) => {
        await inventoryService.reserveStock(tx, [
          { variantId: first.id, quantity: 2 },
          { variantId: second.id, quantity: 2 },
        ]);
      });
    } catch (error) {
      failure = error;
    }

    expect(failure).toBeInstanceOf(InvariantError);
    expect(failure).toMatchObject({ details: { variantId: second.id } });
    expect((await inventoryService.getStock(first.id)).quantity).toBe(5);
    expect((await inventoryService.getStock(second.id)).quantity).toBe(1);
  });

  it("treats a variant with no inventory row as zero stock", async () => {
    const variant = await makeVariant();

    await expect(
      inventoryService.reserveStock(db, [
        { variantId: variant.id, quantity: 1 },
      ]),
    ).rejects.toBeInstanceOf(InvariantError);

    expect((await inventoryService.getStock(variant.id)).quantity).toBe(0);
    expect(await inventoryRowCount(variant.id)).toBe(0);
  });

  it("merges duplicate variant ids before reserving", async () => {
    const variant = await makeVariant();
    await inventoryService.setQuantity(variant.id, 3);

    let failure: unknown;
    try {
      await inventoryService.reserveStock(db, [
        { variantId: variant.id, quantity: 2 },
        { variantId: variant.id, quantity: 2 },
      ]);
    } catch (error) {
      failure = error;
    }

    expect(failure).toBeInstanceOf(InvariantError);
    expect(failure).toMatchObject({
      details: { variantId: variant.id, quantity: 4 },
    });
    expect((await inventoryService.getStock(variant.id)).quantity).toBe(3);
  });

  it("rejects invalid quantities before any write", async () => {
    const variant = await makeVariant();
    await inventoryService.setQuantity(variant.id, 3);

    for (const quantity of [0, -1, 1.5]) {
      await expect(
        inventoryService.reserveStock(db, [{ variantId: variant.id, quantity }]),
      ).rejects.toBeInstanceOf(BadRequestError);
      await expect(
        inventoryService.releaseStock(db, [{ variantId: variant.id, quantity }]),
      ).rejects.toBeInstanceOf(BadRequestError);
    }

    expect((await inventoryService.getStock(variant.id)).quantity).toBe(3);
  });

  it("throws when releasing a variant with no inventory row", async () => {
    const variant = await makeVariant();

    await expect(
      inventoryService.releaseStock(db, [
        { variantId: variant.id, quantity: 1 },
      ]),
    ).rejects.toBeInstanceOf(InvariantError);

    expect(await inventoryRowCount(variant.id)).toBe(0);
  });

  it("rolls a reservation back when the transaction later throws", async () => {
    const variant = await makeVariant();
    await inventoryService.setQuantity(variant.id, 5);

    await expect(
      db.transaction(async (tx) => {
        await inventoryService.reserveStock(tx, [
          { variantId: variant.id, quantity: 2 },
        ]);
        throw new Error("checkout failed");
      }),
    ).rejects.toThrow("checkout failed");

    expect((await inventoryService.getStock(variant.id)).quantity).toBe(5);
  });

  it("lets exactly one concurrent reservation take the last unit", async () => {
    const variant = await makeVariant();
    await inventoryService.setQuantity(variant.id, 1);

    const results = await concurrently([
      () =>
        db.transaction((tx) =>
          inventoryService.reserveStock(tx, [
            { variantId: variant.id, quantity: 1 },
          ]),
        ),
      () =>
        db.transaction((tx) =>
          inventoryService.reserveStock(tx, [
            { variantId: variant.id, quantity: 1 },
          ]),
        ),
    ]);

    expect(fulfilledCount(results)).toBe(1);
    expect(firstRejection(results)).toBeInstanceOf(InvariantError);
    expect((await inventoryService.getStock(variant.id)).quantity).toBe(0);
  });

  it("does not deadlock when concurrent reservations use opposite line order", async () => {
    const first = await makeVariant("order-a");
    const second = await makeVariant("order-b");
    await inventoryService.setQuantity(first.id, 10);
    await inventoryService.setQuantity(second.id, 10);

    const results = await concurrently([
      () =>
        db.transaction((tx) =>
          inventoryService.reserveStock(tx, [
            { variantId: first.id, quantity: 1 },
            { variantId: second.id, quantity: 1 },
          ]),
        ),
      () =>
        db.transaction((tx) =>
          inventoryService.reserveStock(tx, [
            { variantId: second.id, quantity: 1 },
            { variantId: first.id, quantity: 1 },
          ]),
        ),
    ]);

    expect(results.every((result) => result.status === "fulfilled")).toBe(true);
    expect((await inventoryService.getStock(first.id)).quantity).toBe(8);
    expect((await inventoryService.getStock(second.id)).quantity).toBe(8);
  });

  it("accepts exactly three of five concurrent single-unit reservations", async () => {
    const variant = await makeVariant();
    await inventoryService.setQuantity(variant.id, 3);

    const results = await concurrently(
      Array.from(
        { length: 5 },
        () => () =>
          db.transaction((tx) =>
            inventoryService.reserveStock(tx, [
              { variantId: variant.id, quantity: 1 },
            ]),
          ),
      ),
    );

    expect(fulfilledCount(results)).toBe(3);
    const rejections = results.filter((result) => result.status === "rejected");
    expect(rejections).toHaveLength(2);
    expect(
      rejections.every((result) => result.reason instanceof InvariantError),
    ).toBe(true);
    expect((await inventoryService.getStock(variant.id)).quantity).toBe(0);
  });
});
