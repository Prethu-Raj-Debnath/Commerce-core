import { beforeEach, describe, expect, it } from "vitest";

import { InvariantError, NotFoundError } from "@/lib/api/errors";
import * as categoryService from "@/modules/catalog/services/category-service";
import * as productService from "@/modules/catalog/services/product-service";
import * as variantService from "@/modules/catalog/services/variant-service";
import * as inventoryService from "@/modules/inventory/service";
import { concurrently } from "@/test/concurrency";
import { resetDatabase } from "@/test/db";

beforeEach(resetDatabase);

async function makeVariant() {
  const category = await categoryService.createCategory({
    name: "Stock",
    slug: "stock",
  });
  const product = await productService.createProduct({
    name: "Stocked",
    slug: "stocked",
    categoryIds: [category.id],
  });
  return variantService.createVariant(product.id, {
    sku: "STOCK-1",
    price: 500,
  });
}

describe("inventory service", () => {
  it("defaults to zero when no row exists yet", async () => {
    const variant = await makeVariant();
    expect(await inventoryService.getStock(variant.id)).toEqual({
      quantity: 0,
      lowStockThreshold: 0,
    });
  });

  it("sets and adjusts quantity", async () => {
    const variant = await makeVariant();

    await inventoryService.setQuantity(variant.id, 10);
    const adjusted = await inventoryService.adjustQuantity(variant.id, -3);

    expect(adjusted.quantity).toBe(7);
  });

  it("refuses an adjustment below zero", async () => {
    const variant = await makeVariant();
    await inventoryService.setQuantity(variant.id, 2);

    await expect(
      inventoryService.adjustQuantity(variant.id, -5),
    ).rejects.toBeInstanceOf(InvariantError);
  });

  it("refuses to stock a variant that does not exist", async () => {
    await expect(
      inventoryService.setQuantity(crypto.randomUUID(), 1),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it("flags low stock at or below the threshold", () => {
    expect(inventoryService.isLowStock(2, 5)).toBe(true);
    expect(inventoryService.isLowStock(6, 5)).toBe(false);
  });

  it("does not lose concurrent adjustments when no row exists yet", async () => {
    const variant = await makeVariant();

    // All five overlap. A read-modify-write implementation would let each read
    // quantity 0 and collapse the result to a single increment (1), so this
    // fails against the old code and passes only with the atomic update.
    const results = await concurrently(
      Array.from(
        { length: 5 },
        () => () => inventoryService.adjustQuantity(variant.id, 1),
      ),
    );

    expect(results.every((r) => r.status === "fulfilled")).toBe(true);
    expect((await inventoryService.getStock(variant.id)).quantity).toBe(5);
  });

  it("never drives stock below zero under concurrent decrements", async () => {
    const variant = await makeVariant();
    await inventoryService.setQuantity(variant.id, 3);

    // Three concurrent -2 from 3: exactly one can land. A read-modify-write
    // implementation would let all three read 3, all pass the guard, and all
    // write 1 (succeeded === 3), so this discriminates too.
    const results = await concurrently(
      Array.from(
        { length: 3 },
        () => () => inventoryService.adjustQuantity(variant.id, -2),
      ),
    );

    const succeeded = results.filter((r) => r.status === "fulfilled").length;
    expect(succeeded).toBe(1);
    expect((await inventoryService.getStock(variant.id)).quantity).toBe(1);
  });
});
