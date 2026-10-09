import { beforeEach, describe, expect, it } from "vitest";

import { ConflictError, InvariantError } from "@/lib/api/errors";
import * as categoryService from "@/modules/catalog/services/category-service";
import * as optionService from "@/modules/catalog/services/option-service";
import * as productService from "@/modules/catalog/services/product-service";
import * as variantService from "@/modules/catalog/services/variant-service";
import { concurrently, firstRejection, fulfilledCount } from "@/test/concurrency";
import { resetDatabase } from "@/test/db";

beforeEach(resetDatabase);

/**
 * Build a product with N categories and M variants, optionally published.
 * Every product-level invariant under test (≥1 variant, ≥1 category) is
 * expressed here so each test starts from a known, valid state.
 */
async function createProductWith(
  options: { categories?: number; variants?: number; publish?: boolean } = {},
) {
  const { categories: categoryCount = 1, variants: variantCount = 1 } = options;

  const categoryIds: string[] = [];
  for (let i = 0; i < categoryCount; i++) {
    const category = await categoryService.createCategory({
      name: `Category ${i}`,
      slug: `category-${i}`,
    });
    categoryIds.push(category.id);
  }

  const product = await productService.createProduct({
    name: "Product",
    slug: "product",
    categoryIds,
  });

  const variantIds: string[] = [];
  for (let i = 0; i < variantCount; i++) {
    const variant = await variantService.createVariant(product.id, {
      sku: `SKU-${i}`,
      price: 1000,
    });
    variantIds.push(variant.id);
  }

  if (options.publish) {
    await productService.publishProduct(product.id);
  }

  return { product, categoryIds, variantIds };
}

describe("catalog concurrency", () => {
  it("lets only one of two concurrent deletes of the final two variants through", async () => {
    const { product, variantIds } = await createProductWith({
      categories: 1,
      variants: 2,
      publish: true,
    });

    const results = await concurrently([
      () => variantService.deleteVariant(variantIds[0]),
      () => variantService.deleteVariant(variantIds[1]),
    ]);

    expect(fulfilledCount(results)).toBe(1);
    expect(firstRejection(results)).toBeInstanceOf(InvariantError);

    const remaining = await variantService.listVariants(product.id);
    expect(remaining).toHaveLength(1);
    const current = await productService.getProduct(product.id);
    expect(current.status).toBe("published");
  });

  it("lets only one of two concurrent unlinks of the final two categories through", async () => {
    const { product, categoryIds } = await createProductWith({
      categories: 2,
      variants: 1,
      publish: true,
    });

    const results = await concurrently([
      () => productService.unlinkCategory(product.id, categoryIds[0]),
      () => productService.unlinkCategory(product.id, categoryIds[1]),
    ]);

    expect(fulfilledCount(results)).toBe(1);
    expect(firstRejection(results)).toBeInstanceOf(InvariantError);

    const current = await productService.getProduct(product.id);
    expect(current.categories).toHaveLength(1);
    expect(current.status).toBe("published");
  });

  it("never leaves a published product with zero variants when publish races a variant delete", async () => {
    const { product, variantIds } = await createProductWith({
      categories: 1,
      variants: 1,
      publish: false,
    });

    const results = await concurrently([
      () => productService.publishProduct(product.id),
      () => variantService.deleteVariant(variantIds[0]),
    ]);

    // Either publish wins (delete then blocked) or delete wins (publish then
    // blocked) — exactly one side can succeed.
    expect(fulfilledCount(results)).toBe(1);
    expect(firstRejection(results)).toBeInstanceOf(InvariantError);

    const current = await productService.getProduct(product.id);
    const variants = await variantService.listVariants(product.id);
    if (current.status === "published") {
      expect(variants.length).toBeGreaterThanOrEqual(1);
    }
  });

  it("never leaves a published product with zero categories when publish races a category unlink", async () => {
    const { product, categoryIds } = await createProductWith({
      categories: 1,
      variants: 1,
      publish: false,
    });

    const results = await concurrently([
      () => productService.publishProduct(product.id),
      () => productService.unlinkCategory(product.id, categoryIds[0]),
    ]);

    expect(fulfilledCount(results)).toBe(1);
    expect(firstRejection(results)).toBeInstanceOf(InvariantError);

    const current = await productService.getProduct(product.id);
    if (current.status === "published") {
      expect(current.categories.length).toBeGreaterThanOrEqual(1);
    }
  });

  it("lets only one of two concurrent creates of the same option combination through", async () => {
    const { product } = await createProductWith({
      categories: 1,
      variants: 0,
      publish: false,
    });

    const option = await optionService.createOption(product.id, "Size");
    const value = await optionService.createOptionValue(option.id, "S");

    const results = await concurrently([
      () =>
        variantService.createVariant(product.id, {
          sku: "CC-1",
          price: 100,
          optionValueIds: [value.id],
        }),
      () =>
        variantService.createVariant(product.id, {
          sku: "CC-2",
          price: 100,
          optionValueIds: [value.id],
        }),
    ]);

    expect(fulfilledCount(results)).toBe(1);
    expect(firstRejection(results)).toBeInstanceOf(ConflictError);

    const variants = await variantService.listVariants(product.id);
    expect(variants).toHaveLength(1);
  });
});
