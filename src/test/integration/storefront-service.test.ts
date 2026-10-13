import { beforeEach, describe, expect, it } from "vitest";

import { eq } from "drizzle-orm";

import { NotFoundError } from "@/lib/api/errors";
import { productImages, products } from "@/lib/db/schema";
import * as categoryService from "@/modules/catalog/services/category-service";
import * as optionService from "@/modules/catalog/services/option-service";
import * as productService from "@/modules/catalog/services/product-service";
import * as storefrontService from "@/modules/catalog/services/storefront-service";
import * as variantService from "@/modules/catalog/services/variant-service";
import * as inventoryService from "@/modules/inventory/service";
import { resetDatabase } from "@/test/db";
import { testDb } from "@/lib/db/test-client";

beforeEach(resetDatabase);

// Image rows are inserted directly: the read contract is what is under test
// here, and image uploads go through Cloudinary (DEC-009), which is not part
// of this suite.
async function insertImage(productId: string, sortOrder: number) {
  const [row] = await testDb
    .insert(productImages)
    .values({
      product_id: productId,
      cloudinary_public_id: `test/${productId}/${sortOrder}`,
      url: `https://example.test/${productId}-${sortOrder}.jpg`,
      alt_text: `image-${sortOrder}`,
      sort_order: sortOrder,
    })
    .returning();
  return row;
}

async function makePublishedProduct(
  slug: string,
  options: { price?: number; categoryId?: string } = {},
) {
  const category =
    options.categoryId ??
    (await categoryService.createCategory({ name: `Cat ${slug}`, slug: `${slug}-cat` }))
      .id;

  const product = await productService.createProduct({
    name: `Product ${slug}`,
    slug,
    categoryIds: [category],
    defaultVariant: { sku: `${slug}-1`, price: options.price ?? 1000 },
  });
  await productService.publishProduct(product.id);
  return product;
}

describe("storefront visibility (DEC-015 purchasable)", () => {
  it("lists only published, enabled, undeleted products", async () => {
    await makePublishedProduct("visible");
    await productService.createProduct({ name: "Draft", slug: "draft" });
    const disabled = await makePublishedProduct("disabled");
    await productService.updateProduct(disabled.id, { isDisabled: true });
    const gone = await makePublishedProduct("gone");
    await productService.deleteProduct(gone.id);

    const result = await storefrontService.listStorefrontProducts();
    expect(result.items.map((item) => item.slug)).toEqual(["visible"]);
  });

  it("returns product detail by slug", async () => {
    await makePublishedProduct("tshirt");

    const detail = await storefrontService.getStorefrontProduct("tshirt");
    expect(detail.slug).toBe("tshirt");
    expect(detail.name).toBe("Product tshirt");
    expect(detail.variants).toHaveLength(1);
  });

  it("throws NotFoundError for draft, disabled, soft-deleted, and unknown slugs", async () => {
    await productService.createProduct({ name: "Draft", slug: "draft" });
    const disabled = await makePublishedProduct("disabled");
    await productService.updateProduct(disabled.id, { isDisabled: true });
    const gone = await makePublishedProduct("gone");
    await productService.deleteProduct(gone.id);

    for (const slug of ["draft", "disabled", "gone", "unknown"]) {
      await expect(
        storefrontService.getStorefrontProduct(slug),
      ).rejects.toBeInstanceOf(NotFoundError);
    }
  });
});

describe("price semantics", () => {
  it("reports the minimum variant price on cards", async () => {
    const product = await makePublishedProduct("shirt", { price: 2500 });
    await variantService.createVariant(product.id, {
      sku: "shirt-2",
      price: 1000,
    });

    const result = await storefrontService.listStorefrontProducts();
    expect(result.items[0].minPrice).toBe(1000);
  });

  it("applies price filters to the minimum variant price", async () => {
    // min 500 (has a 5000 variant too — the aggregate must decide, not the max)
    const cheap = await makePublishedProduct("cheap", { price: 500 });
    await variantService.createVariant(cheap.id, {
      sku: "cheap-2",
      price: 5000,
    });
    await makePublishedProduct("expensive", { price: 3000 });

    const above2000 = await storefrontService.listStorefrontProducts({
      minPrice: "2000",
    });
    expect(above2000.items.map((item) => item.slug)).toEqual(["expensive"]);

    const below1500 = await storefrontService.listStorefrontProducts({
      maxPrice: "1500",
    });
    expect(below1500.items.map((item) => item.slug)).toEqual(["cheap"]);

    const between = await storefrontService.listStorefrontProducts({
      minPrice: "2000",
      maxPrice: "4000",
    });
    expect(between.items.map((item) => item.slug)).toEqual(["expensive"]);
  });
});

describe("availability semantics", () => {
  it("treats a missing inventory row as zero stock", async () => {
    await makePublishedProduct("nostock");

    const result = await storefrontService.listStorefrontProducts();
    expect(result.items[0].inStock).toBe(false);

    const detail = await storefrontService.getStorefrontProduct("nostock");
    expect(detail.variants[0].inStock).toBe(false);
    expect(detail.variants[0].lowStock).toBe(false);
  });

  it("reflects stock on cards, variants, and the inStock filter", async () => {
    const product = await makePublishedProduct("stocked");
    const variant = (
      await variantService.listVariants(product.id)
    )[0];
    await inventoryService.setQuantity(variant.id, 2);
    await inventoryService.setLowStockThreshold(variant.id, 5);
    await makePublishedProduct("unstocked");

    const all = await storefrontService.listStorefrontProducts();
    const bySlug = new Map(all.items.map((item) => [item.slug, item]));
    expect(bySlug.get("stocked")?.inStock).toBe(true);
    expect(bySlug.get("unstocked")?.inStock).toBe(false);

    const detail = await storefrontService.getStorefrontProduct("stocked");
    expect(detail.variants[0].inStock).toBe(true);
    expect(detail.variants[0].lowStock).toBe(true);

    const inStock = await storefrontService.listStorefrontProducts({
      inStock: "true",
    });
    expect(inStock.items.map((item) => item.slug)).toEqual(["stocked"]);

    const outOfStock = await storefrontService.listStorefrontProducts({
      inStock: "false",
    });
    expect(outOfStock.items.map((item) => item.slug)).toEqual(["unstocked"]);
  });
});

describe("image ordering", () => {
  it("orders the gallery by sort_order regardless of insertion order", async () => {
    const product = await makePublishedProduct("gallery");
    const first = await insertImage(product.id, 0);
    await insertImage(product.id, 2);
    await insertImage(product.id, 1);

    const detail = await storefrontService.getStorefrontProduct("gallery");
    expect(detail.images.map((image) => image.sortOrder)).toEqual([0, 1, 2]);
    expect(detail.images[0].id).toBe(first.id);

    const result = await storefrontService.listStorefrontProducts();
    expect(result.items[0].primaryImage?.id).toBe(first.id);
  });

  it("falls back to the first gallery image for variants without one", async () => {
    const product = await makePublishedProduct("fallback");
    const first = await insertImage(product.id, 0);
    const second = await insertImage(product.id, 1);
    await variantService.createVariant(product.id, {
      sku: "fallback-2",
      price: 1500,
      imageId: second.id,
    });

    const detail = await storefrontService.getStorefrontProduct("fallback");
    const bySku = new Map(detail.variants.map((variant) => [variant.sku, variant]));
    expect(bySku.get("fallback-1")?.image?.id).toBe(first.id);
    expect(bySku.get("fallback-2")?.image?.id).toBe(second.id);
  });

  it("regression: admin product reads order images by sort_order too", async () => {
    const product = await makePublishedProduct("admin-order");
    await insertImage(product.id, 2);
    await insertImage(product.id, 0);
    await insertImage(product.id, 1);

    const detail = await productService.getProduct(product.id);
    expect(detail.images.map((image) => image.sort_order)).toEqual([0, 1, 2]);

    const list = await productService.listProducts("published");
    expect(list[0].images.map((image) => image.sort_order)).toEqual([0, 1, 2]);
  });
});

describe("listing order and pagination", () => {
  it("orders newest first and paginates with exact totals", async () => {
    await makePublishedProduct("first");
    await makePublishedProduct("second");
    await makePublishedProduct("third");

    const page1 = await storefrontService.listStorefrontProducts({
      pageSize: "2",
    });
    expect(page1.items.map((item) => item.slug)).toEqual(["third", "second"]);
    expect(page1.total).toBe(3);
    expect(page1.totalPages).toBe(2);

    const page2 = await storefrontService.listStorefrontProducts({
      page: "2",
      pageSize: "2",
    });
    expect(page2.items.map((item) => item.slug)).toEqual(["first"]);

    const beyond = await storefrontService.listStorefrontProducts({
      page: "99",
    });
    expect(beyond.items).toEqual([]);
    expect(beyond.total).toBe(3);
  });

  it("breaks created_at ties deterministically by id", async () => {
    const a = await makePublishedProduct("tie-a");
    const b = await makePublishedProduct("tie-b");

    const sameMoment = new Date("2026-01-01T00:00:00.000Z");
    await testDb
      .update(products)
      .set({ created_at: sameMoment })
      .where(eq(products.id, a.id));
    await testDb
      .update(products)
      .set({ created_at: sameMoment })
      .where(eq(products.id, b.id));

    const result = await storefrontService.listStorefrontProducts();
    const expected = [a.id, b.id].sort((x, y) => y.localeCompare(x));
    expect(result.items.map((item) => item.id)).toEqual(expected);
  });
});

describe("category filter", () => {
  it("includes descendant categories and matches nothing for unknown slugs", async () => {
    const parent = await categoryService.createCategory({
      name: "Parent",
      slug: "parent",
    });
    const child = await categoryService.createCategory({
      name: "Child",
      slug: "child",
      parentId: parent.id,
    });
    await makePublishedProduct("parent-item", { categoryId: parent.id });
    await makePublishedProduct("child-item", { categoryId: child.id });

    const underParent = await storefrontService.listStorefrontProducts({
      categorySlug: "parent",
    });
    expect(underParent.items.map((item) => item.slug).sort()).toEqual([
      "child-item",
      "parent-item",
    ]);

    const underChild = await storefrontService.listStorefrontProducts({
      categorySlug: "child",
    });
    expect(underChild.items.map((item) => item.slug)).toEqual(["child-item"]);

    const unknown = await storefrontService.listStorefrontProducts({
      categorySlug: "nope",
    });
    expect(unknown.items).toEqual([]);
    expect(unknown.total).toBe(0);
  });
});

describe("options and variants", () => {
  it("exposes options with values and per-variant option value ids", async () => {
    const product = await makePublishedProduct("sized");
    const size = await optionService.createOption(product.id, "Size");
    const small = await optionService.createOptionValue(size.id, "S");
    await variantService.createVariant(product.id, {
      sku: "sized-S",
      price: 1200,
      optionValueIds: [small.id],
    });

    const detail = await storefrontService.getStorefrontProduct("sized");
    expect(detail.options).toHaveLength(1);
    expect(detail.options[0].name).toBe("Size");
    expect(detail.options[0].values.map((value) => value.value)).toEqual(["S"]);

    const sizedVariant = detail.variants.find(
      (variant) => variant.sku === "sized-S",
    );
    expect(sizedVariant?.optionValueIds).toEqual([small.id]);
    expect(sizedVariant?.price).toBe(1200);
  });
});
