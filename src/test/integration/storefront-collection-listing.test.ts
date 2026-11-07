import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";

import { products } from "@/lib/db/schema";
import { testDb } from "@/lib/db/test-client";
import * as categoryService from "@/modules/catalog/services/category-service";
import * as collectionService from "@/modules/catalog/services/collection-service";
import * as productService from "@/modules/catalog/services/product-service";
import * as storefrontService from "@/modules/catalog/services/storefront-service";
import * as variantService from "@/modules/catalog/services/variant-service";
import * as inventoryService from "@/modules/inventory/service";
import { resetDatabase } from "@/test/db";

beforeEach(resetDatabase);

async function makeProduct(
  name: string,
  slug: string,
  price: number,
  categoryId: string,
  options: {
    status?: "draft" | "published";
    stock?: number;
    description?: string;
    createdAt?: Date;
  } = {},
) {
  const product = await productService.createProduct({
    name,
    slug,
    description: options.description,
    categoryIds: [categoryId],
    defaultVariant: { sku: `${slug}-sku`, price },
  });

  if (options.status !== "draft") {
    await productService.publishProduct(product.id);
  }

  if (options.stock !== undefined) {
    const [variant] = await variantService.listVariants(product.id);
    await inventoryService.setQuantity(variant.id, options.stock);
  }

  if (options.createdAt) {
    await testDb
      .update(products)
      .set({ created_at: options.createdAt })
      .where(eq(products.id, product.id));
  }

  return product;
}

describe("storefront listing with collections (DEC-044, DEC-045)", () => {
  it("filters products by collectionSlug and defaults to featured sort order", async () => {
    const cat = await categoryService.createCategory({
      name: "Cat 1",
      slug: "cat-1",
    });

    const p1 = await makeProduct("Product 1", "p-1", 1000, cat.id);
    const p2 = await makeProduct("Product 2", "p-2", 2000, cat.id);
    const p3 = await makeProduct("Product 3", "p-3", 3000, cat.id);
    await makeProduct("Product 4", "p-4", 4000, cat.id); // Not in collection

    const col = await collectionService.createCollection({
      name: "Curated Set",
      slug: "curated-set",
      isPublished: true,
    });

    // Manual ordering: p3 (sort_order 0), p1 (sort_order 1), p2 (sort_order 2)
    await collectionService.setCollectionProducts(col.id, [p3.id, p1.id, p2.id]);

    // When sort is omitted, default order is featured (DEC-045)
    const result = await storefrontService.listStorefrontProducts({
      collectionSlug: "curated-set",
    });

    expect(result.total).toBe(3);
    expect(result.items.map((i) => i.slug)).toEqual(["p-3", "p-1", "p-2"]);
  });

  it("handles featured tiebreak behavior deterministically by created_at DESC, id DESC", async () => {
    const cat = await categoryService.createCategory({
      name: "Cat 2",
      slug: "cat-2",
    });

    const t1 = new Date("2026-01-01T10:00:00.000Z");
    const t2 = new Date("2026-01-01T11:00:00.000Z");

    const pOld = await makeProduct("Old Tie", "p-old", 1000, cat.id, { createdAt: t1 });
    const pNew = await makeProduct("New Tie", "p-new", 1000, cat.id, { createdAt: t2 });

    const col = await collectionService.createCollection({
      name: "Tie Collection",
      slug: "tie-col",
      isPublished: true,
    });

    // Both products assigned sort_order 0 directly in DB to simulate equal sort_orders
    const { collectionProducts } = await import("@/lib/db/schema");
    await testDb.insert(collectionProducts).values([
      { collection_id: col.id, product_id: pOld.id, sort_order: 0 },
      { collection_id: col.id, product_id: pNew.id, sort_order: 0 },
    ]);

    const result = await storefrontService.listStorefrontProducts({
      collectionSlug: "tie-col",
      sort: "featured",
    });

    expect(result.items.map((i) => i.slug)).toEqual(["p-new", "p-old"]);
  });

  it("silently falls back to newest when sort=featured is requested without collectionSlug", async () => {
    const cat = await categoryService.createCategory({
      name: "Cat 3",
      slug: "cat-3",
    });

    const t1 = new Date("2026-01-01T10:00:00.000Z");
    const t2 = new Date("2026-01-01T11:00:00.000Z");

    await makeProduct("Old", "old-prod", 1000, cat.id, { createdAt: t1 });
    await makeProduct("New", "new-prod", 2000, cat.id, { createdAt: t2 });

    const result = await storefrontService.listStorefrontProducts({
      sort: "featured",
    });

    expect(result.items.map((i) => i.slug)).toEqual(["new-prod", "old-prod"]);
  });

  it("never leaks draft or non-purchasable products even if they are collection members", async () => {
    const cat = await categoryService.createCategory({
      name: "Cat 4",
      slug: "cat-4",
    });

    const pPub = await makeProduct("Published", "p-pub", 1000, cat.id);
    const pDraft = await makeProduct("Draft", "p-draft", 2000, cat.id, { status: "draft" });

    const col = await collectionService.createCollection({
      name: "Mixed Status",
      slug: "mixed-status",
      isPublished: true,
    });

    await collectionService.setCollectionProducts(col.id, [pDraft.id, pPub.id]);

    const result = await storefrontService.listStorefrontProducts({
      collectionSlug: "mixed-status",
    });

    expect(result.total).toBe(1);
    expect(result.items.map((i) => i.slug)).toEqual(["p-pub"]);
  });

  it("returns empty result for unknown or unpublished collectionSlug", async () => {
    const cat = await categoryService.createCategory({
      name: "Cat 5",
      slug: "cat-5",
    });
    const p1 = await makeProduct("P1", "p-unpub-1", 1000, cat.id);

    const unpublishedCol = await collectionService.createCollection({
      name: "Secret Picks",
      slug: "secret-picks",
      isPublished: false,
    });
    await collectionService.setCollectionProducts(unpublishedCol.id, [p1.id]);

    const forUnpublished = await storefrontService.listStorefrontProducts({
      collectionSlug: "secret-picks",
    });
    expect(forUnpublished.total).toBe(0);
    expect(forUnpublished.items).toEqual([]);

    const forUnknown = await storefrontService.listStorefrontProducts({
      collectionSlug: "does-not-exist",
    });
    expect(forUnknown.total).toBe(0);
    expect(forUnknown.items).toEqual([]);
  });

  it("composes collection filter with price, inStock, category, and q", async () => {
    const catA = await categoryService.createCategory({
      name: "Cat A",
      slug: "cat-a",
    });
    const catB = await categoryService.createCategory({
      name: "Cat B",
      slug: "cat-b",
    });

    const pA = await makeProduct("Blue Cotton Shirt", "blue-shirt", 1500, catA.id, {
      description: "Breathable cotton shirt",
      stock: 5,
    });
    const pB = await makeProduct("Blue Linen Shirt", "blue-linen", 4500, catA.id, {
      description: "Cool linen shirt",
      stock: 0,
    });
    const pC = await makeProduct("Blue Silk Shirt", "blue-silk", 9500, catB.id, {
      description: "Fine silk shirt",
      stock: 2,
    });

    const col = await collectionService.createCollection({
      name: "Blue Shirts Collection",
      slug: "blue-shirts",
      isPublished: true,
    });

    await collectionService.setCollectionProducts(col.id, [pA.id, pB.id, pC.id]);

    // Compose with price filter
    const under50 = await storefrontService.listStorefrontProducts({
      collectionSlug: "blue-shirts",
      maxPrice: "3000",
    });
    expect(under50.items.map((i) => i.slug)).toEqual(["blue-shirt"]);

    // Compose with inStock
    const inStockOnly = await storefrontService.listStorefrontProducts({
      collectionSlug: "blue-shirts",
      inStock: "true",
    });
    expect(inStockOnly.items.map((i) => i.slug)).toEqual(["blue-shirt", "blue-silk"]);

    // Compose with category
    const catAOnly = await storefrontService.listStorefrontProducts({
      collectionSlug: "blue-shirts",
      categorySlug: "cat-a",
    });
    expect(catAOnly.items.map((i) => i.slug)).toEqual(["blue-shirt", "blue-linen"]);

    // Compose with search q
    const linenMatch = await storefrontService.listStorefrontProducts({
      collectionSlug: "blue-shirts",
      q: "linen",
    });
    expect(linenMatch.items.map((i) => i.slug)).toEqual(["blue-linen"]);

    // Override sort with price-desc inside collection
    const priceDesc = await storefrontService.listStorefrontProducts({
      collectionSlug: "blue-shirts",
      sort: "price-desc",
    });
    expect(priceDesc.items.map((i) => i.slug)).toEqual([
      "blue-silk",
      "blue-linen",
      "blue-shirt",
    ]);
  });
});
