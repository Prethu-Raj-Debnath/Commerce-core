import { renderToStaticMarkup } from "react-dom/server";

import { beforeEach, describe, expect, it } from "vitest";

import SearchPage, {
  generateMetadata,
} from "@/app/(storefront)/search/page";
import { productCategories, products, variants } from "@/lib/db/schema";
import * as categoryService from "@/modules/catalog/services/category-service";
import * as productService from "@/modules/catalog/services/product-service";
import { listStorefrontProducts } from "@/modules/catalog/services/storefront-service";
import { resetDatabase } from "@/test/db";
import { testDb } from "@/lib/db/test-client";

beforeEach(resetDatabase);

type SearchParams = Record<string, string | string[] | undefined>;

async function renderSearchPage(searchParams: SearchParams = {}): Promise<string> {
  return SearchPage({ searchParams: Promise.resolve(searchParams) }).then(
    (node) => renderToStaticMarkup(node),
  );
}

function metadataFor(searchParams: SearchParams = {}) {
  return generateMetadata({ searchParams: Promise.resolve(searchParams) });
}

async function makePublishedProduct(
  name: string,
  slug: string,
  options: { description?: string; categoryId?: string } = {},
) {
  const categoryId =
    options.categoryId ??
    (await categoryService.createCategory({ name: `Cat ${slug}`, slug: `${slug}-cat` }))
      .id;
  const product = await productService.createProduct({
    name,
    slug,
    description: options.description,
    categoryIds: [categoryId],
    defaultVariant: { sku: `${slug}-1`, price: 1000 },
  });
  await productService.publishProduct(product.id);
  return product;
}

/** Bulk fixture: `Prefix NN`, published, one variant each, in a new category. */
async function seedProducts(count: number, prefix: string) {
  const category = await categoryService.createCategory({
    name: `Seed ${prefix}`,
    slug: `${prefix.toLowerCase()}-seed`,
  });
  const base = Date.parse("2026-01-01T00:00:00.000Z");
  const rows = Array.from({ length: count }, (_, index) => ({
    name: `${prefix} ${String(index + 1).padStart(2, "0")}`,
    slug: `${prefix.toLowerCase()}-${index + 1}`,
    status: "published" as const,
    created_at: new Date(base + index * 60_000),
    updated_at: new Date(base + index * 60_000),
  }));

  const inserted = await testDb.insert(products).values(rows).returning();
  inserted.sort((a, b) => a.created_at.getTime() - b.created_at.getTime());

  await testDb.insert(variants).values(
    inserted.map((product, index) => ({
      product_id: product.id,
      sku: `SKU-${index + 1}`,
      price: 1000 + index,
    })),
  );
  await testDb.insert(productCategories).values(
    inserted.map((product) => ({
      product_id: product.id,
      category_id: category.id,
    })),
  );
  return category;
}

describe("listStorefrontProducts search (DEC-011)", () => {
  it("matches product names case-insensitively", async () => {
    await makePublishedProduct("Linen Shirt", "linen-shirt");
    await makePublishedProduct("Wool Trousers", "wool-trousers");

    const result = await listStorefrontProducts({ q: "LINEN" });
    expect(result.items.map((item) => item.slug)).toEqual(["linen-shirt"]);

    const stemmed = await listStorefrontProducts({ q: "shirts" });
    expect(stemmed.items.map((item) => item.slug)).toEqual(["linen-shirt"]);
  });

  it("matches descriptions and finds null-description products by name", async () => {
    await makePublishedProduct("Alpha Bowl", "alpha-bowl", {
      description: "Handmade ceramic glaze.",
    });
    await makePublishedProduct("Beta Cup", "beta-cup");

    const viaDescription = await listStorefrontProducts({ q: "ceramic" });
    expect(viaDescription.items.map((item) => item.slug)).toEqual([
      "alpha-bowl",
    ]);

    const viaName = await listStorefrontProducts({ q: "beta" });
    expect(viaName.items.map((item) => item.slug)).toEqual(["beta-cup"]);
  });

  it("ignores blank and whitespace-only queries entirely", async () => {
    await makePublishedProduct("Linen Shirt", "linen-shirt");
    await makePublishedProduct("Wool Trousers", "wool-trousers");

    for (const q of ["", "   "]) {
      const result = await listStorefrontProducts({ q });
      expect(result.total).toBe(2);
    }
  });

  it("returns nothing for unknown terms", async () => {
    await makePublishedProduct("Linen Shirt", "linen-shirt");

    const result = await listStorefrontProducts({ q: "zebra" });
    expect(result.items).toEqual([]);
    expect(result.total).toBe(0);
  });

  it("never leaks non-purchasable products", async () => {
    await makePublishedProduct("Blue Shirt", "blue-shirt");
    await productService.createProduct({
      name: "Red Shirt",
      slug: "red-shirt",
      defaultVariant: { sku: "red-1", price: 1000 },
    });
    const disabled = await makePublishedProduct("Green Shirt", "green-shirt");
    await productService.updateProduct(disabled.id, { isDisabled: true });
    const gone = await makePublishedProduct("Pink Shirt", "pink-shirt");
    await productService.deleteProduct(gone.id);

    const result = await listStorefrontProducts({ q: "shirt" });
    expect(result.items.map((item) => item.slug)).toEqual(["blue-shirt"]);
  });

  it("combines with the category filter", async () => {
    const catA = await categoryService.createCategory({
      name: "Cat A",
      slug: "cat-a",
    });
    const catB = await categoryService.createCategory({
      name: "Cat B",
      slug: "cat-b",
    });
    await makePublishedProduct("Widget A", "widget-a", { categoryId: catA.id });
    await makePublishedProduct("Widget B", "widget-b", { categoryId: catB.id });

    const result = await listStorefrontProducts({
      q: "widget",
      categorySlug: "cat-a",
    });
    expect(result.items.map((item) => item.slug)).toEqual(["widget-a"]);
    expect(result.total).toBe(1);
  });

  it("indexes rows written outside the service layer", async () => {
    const category = await categoryService.createCategory({
      name: "Direct",
      slug: "direct-cat",
    });
    const [product] = await testDb
      .insert(products)
      .values({
        name: "Direct Insert Gadget",
        slug: "direct-gadget",
        status: "published",
      })
      .returning();
    await testDb.insert(variants).values({
      product_id: product.id,
      sku: "DIRECT-1",
      price: 1000,
    });
    await testDb.insert(productCategories).values({
      product_id: product.id,
      category_id: category.id,
    });

    const result = await listStorefrontProducts({ q: "gadget" });
    expect(result.items.map((item) => item.slug)).toEqual(["direct-gadget"]);
  });
});

describe("/search page", () => {
  it("renders the form and results for a query", async () => {
    await makePublishedProduct("Linen Shirt", "linen-shirt");

    const html = await renderSearchPage({ q: "linen" });

    expect(html).toContain('action="/search"');
    expect(html).toContain('value="linen"');
    expect(html).toContain("Linen Shirt");
    expect(html).toContain("result for");
  });

  it("preserves the query through pagination links", async () => {
    await seedProducts(25, "Widget");

    const page1 = await renderSearchPage({ q: "widget" });
    expect(page1).toContain("Widget 25");
    expect(page1).toContain("Page 1 of 2");
    expect(page1).toContain('href="/search?q=widget&amp;page=2"');

    const page2 = await renderSearchPage({ q: "widget", page: "2" });
    expect(page2).toContain("Widget 01");
    expect(page2).toContain("Page 2 of 2");
    expect(page2).toContain('href="/search?q=widget"');

    const invalid = await renderSearchPage({ q: "widget", page: "abc" });
    expect(invalid).toContain("Page 1 of 2");
  });

  it("handles blank queries and no-results cleanly", async () => {
    await makePublishedProduct("Linen Shirt", "linen-shirt");

    const blank = await renderSearchPage({ q: "" });
    expect(blank).toContain("Enter a search term to find products.");
    expect(blank).not.toContain("Linen Shirt");

    const whitespace = await renderSearchPage({ q: "   " });
    expect(whitespace).toContain("Enter a search term to find products.");

    const noResults = await renderSearchPage({ q: "zebra" });
    expect(noResults).toContain("No products found");
  });

  it("sets noindex search metadata with a stable canonical", async () => {
    const withQuery = await metadataFor({ q: "linen" });
    expect(withQuery.title).toBe("Search — linen");
    expect(withQuery.alternates?.canonical).toBe("/search");
    expect(typeof withQuery.robots).toBe("object");
    expect(withQuery.robots).not.toBeNull();
    if (typeof withQuery.robots === "object" && withQuery.robots !== null) {
      expect(withQuery.robots.index).toBe(false);
    }

    const withoutQuery = await metadataFor();
    expect(withoutQuery.title).toBe("Search");
    expect(typeof withoutQuery.robots).toBe("object");
    expect(withoutQuery.robots).not.toBeNull();
    if (typeof withoutQuery.robots === "object" && withoutQuery.robots !== null) {
      expect(withoutQuery.robots.index).toBe(false);
    }
  });
});
