import { beforeEach, describe, expect, it } from "vitest";

import {
  BadRequestError,
  ConflictError,
  InvariantError,
  NotFoundError,
} from "@/lib/api/errors";
import * as categoryService from "@/modules/catalog/services/category-service";
import * as optionService from "@/modules/catalog/services/option-service";
import * as productService from "@/modules/catalog/services/product-service";
import * as variantService from "@/modules/catalog/services/variant-service";
import { resetDatabase } from "@/test/db";

beforeEach(resetDatabase);

async function makeProduct(slug: string) {
  const category = await categoryService.createCategory({
    name: `Cat ${slug}`,
    slug: `${slug}-cat`,
  });
  return productService.createProduct({
    name: `Product ${slug}`,
    slug,
    categoryIds: [category.id],
  });
}

describe("variant service", () => {
  it("rejects a duplicate option-value combination within a product", async () => {
    const product = await makeProduct("dupes");
    const option = await optionService.createOption(product.id, "Size");
    const small = await optionService.createOptionValue(option.id, "S");

    await variantService.createVariant(product.id, {
      sku: "DUP-1",
      price: 1000,
      optionValueIds: [small.id],
    });

    await expect(
      variantService.createVariant(product.id, {
        sku: "DUP-2",
        price: 1000,
        optionValueIds: [small.id],
      }),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it("rejects option values that belong to a different product", async () => {
    const product = await makeProduct("owner");
    const other = await makeProduct("other");
    const otherOption = await optionService.createOption(other.id, "Color");
    const otherValue = await optionService.createOptionValue(
      otherOption.id,
      "Red",
    );

    await expect(
      variantService.createVariant(product.id, {
        sku: "MISMATCH-1",
        price: 1000,
        optionValueIds: [otherValue.id],
      }),
    ).rejects.toBeInstanceOf(BadRequestError);
  });

  it("blocks deleting the last variant of a published product (DEC-019a)", async () => {
    const product = await makeProduct("published");
    const variant = await variantService.createVariant(product.id, {
      sku: "ONLY-1",
      price: 1000,
    });
    await productService.publishProduct(product.id);

    await expect(variantService.deleteVariant(variant.id)).rejects.toBeInstanceOf(
      InvariantError,
    );
  });

  it("allows deleting the last variant of a draft product", async () => {
    const product = await makeProduct("draft");
    const variant = await variantService.createVariant(product.id, {
      sku: "DRAFT-1",
      price: 1000,
    });

    await variantService.deleteVariant(variant.id);
    expect(await variantService.listVariants(product.id)).toHaveLength(0);
  });

  it("rejects selecting multiple values from the same option on one variant (BUG-003)", async () => {
    const product = await makeProduct("multi-same-option");
    const sizeOption = await optionService.createOption(product.id, "Size");
    const small = await optionService.createOptionValue(sizeOption.id, "S");
    const medium = await optionService.createOptionValue(sizeOption.id, "M");

    await expect(
      variantService.createVariant(product.id, {
        sku: "IMPOSSIBLE-SM",
        price: 1500,
        optionValueIds: [small.id, medium.id],
      }),
    ).rejects.toBeInstanceOf(BadRequestError);
  });

  it("blocks mutations on soft-deleted products, options, and variants (BUG-006)", async () => {
    const product = await makeProduct("soft-deleted-guard");
    const option = await optionService.createOption(product.id, "Color");
    const value = await optionService.createOptionValue(option.id, "Black");
    const variant = await variantService.createVariant(product.id, {
      sku: "DEL-GUARD-1",
      price: 2000,
      optionValueIds: [value.id],
    });

    await productService.deleteProduct(product.id);

    await expect(
      productService.updateProduct(product.id, { name: "Revived" }),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      productService.publishProduct(product.id),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      productService.deleteProduct(product.id),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      variantService.createVariant(product.id, { sku: "DEL-GUARD-2", price: 1000 }),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      variantService.updateVariant(variant.id, { price: 3000 }),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      optionService.updateOption(option.id, "Shade"),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      optionService.updateOptionValue(value.id, "Charcoal"),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});
