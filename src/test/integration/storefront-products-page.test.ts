import { renderToStaticMarkup } from "react-dom/server";

import { beforeEach, describe, expect, it } from "vitest";

import ProductsPage, {
  generateMetadata,
} from "@/app/(storefront)/products/page";
import * as categoryService from "@/modules/catalog/services/category-service";
import {
  productCategories,
  products,
  variants,
} from "@/lib/db/schema";
import { resetDatabase } from "@/test/db";
import { testDb } from "@/lib/db/test-client";

beforeEach(resetDatabase);

type SearchParams = Record<string, string | string[] | undefined>;

function renderProductsPage(params: SearchParams = {}): Promise<string> {
  return ProductsPage({ searchParams: Promise.resolve(params) }).then((node) =>
    renderToStaticMarkup(node),
  );
}

function metadataFor(params: SearchParams = {}) {
  return generateMetadata({ searchParams: Promise.resolve(params) });
}

/**
 * Bulk fixture: products 01..N, published, each with one variant, all in one
 * category. `created_at` is set explicitly so "Product 01" is the oldest and
 * "Product NN" the newest — the listing is newest-first, so page 1 holds the
 * highest numbers. Inserted directly for speed; the read contract itself is
 * covered by storefront-service tests.
 */
async function seedProducts(count: number) {
  const category = await categoryService.createCategory({
    name: "Seed",
    slug: "seed-cat",
  });
  const base = Date.parse("2026-01-01T00:00:00.000Z");
  const rows = Array.from({ length: count }, (_, index) => ({
    name: `Product ${String(index + 1).padStart(2, "0")}`,
    slug: `product-${index + 1}`,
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
}

describe("/products page", () => {
  it("renders the first page by default with pagination links", async () => {
    await seedProducts(25);

    const html = await renderProductsPage();

    expect(html).toContain("Product 25");
    expect(html).toContain("Product 02");
    expect(html).not.toContain("Product 01");
    expect(html).toContain("25 products");
    expect(html).toContain("Page 1 of 2");
    expect(html).toContain('href="/products?page=2"');
    expect(html).toContain("$10.24");
  });

  it("renders page 2 from the ?page parameter", async () => {
    await seedProducts(25);

    const html = await renderProductsPage({ page: "2" });

    expect(html).toContain("Product 01");
    expect(html).not.toContain("Product 25");
    expect(html).toContain("Page 2 of 2");
    expect(html).toContain('href="/products"');
    expect(html).not.toContain('href="/products?page=3"');
  });

  it("falls back to the first page for invalid page parameters", async () => {
    await seedProducts(25);

    for (const bad of ["abc", "0", "-1", "1.5", ""]) {
      const html = await renderProductsPage({ page: bad });
      expect(html).toContain("Page 1 of 2");
      expect(html).toContain("Product 25");
    }

    const duplicated = await renderProductsPage({ page: ["2", "3"] });
    expect(duplicated).toContain("Page 1 of 2");
  });

  it("shows an empty state without pagination when the catalog is empty", async () => {
    const html = await renderProductsPage();

    expect(html).toContain("No products to show yet.");
    expect(html).not.toContain('aria-label="Pagination"');
    expect(html).not.toContain("Page 1 of");
  });

  it("handles pages beyond the last page without misleading counts", async () => {
    await seedProducts(25);

    const html = await renderProductsPage({ page: "99" });

    expect(html).toContain("No products on this page.");
    expect(html).toContain("25 products");
    expect(html).toContain('href="/products"');
    expect(html).not.toContain("Page 99 of 2");
    expect(html).not.toContain('aria-label="Pagination"');
    expect(html).not.toContain("Next");
  });

  it("keeps pagination links free of unrecognized parameters", async () => {
    await seedProducts(25);

    const html = await renderProductsPage({
      page: "2",
      junk: "1",
    });

    expect(html).toContain("Product 01");
    expect(html).not.toContain("junk");
  });

  it("sets page titles and DEC-004 canonical URLs", async () => {
    await seedProducts(25);

    const first = await metadataFor();
    expect(first.title).toBe("Products");
    expect(first.alternates?.canonical).toBe("/products");

    const second = await metadataFor({ page: "2" });
    expect(second.title).toBe("Products — Page 2");
    expect(second.alternates?.canonical).toBe("/products?page=2");

    const invalid = await metadataFor({ page: "abc" });
    expect(invalid.title).toBe("Products");
    expect(invalid.alternates?.canonical).toBe("/products");

    const beyond = await metadataFor({ page: "99" });
    expect(beyond.title).toBe("Products");
    expect(beyond.alternates?.canonical).toBe("/products");
  });
});
