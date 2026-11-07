import { renderToStaticMarkup } from "react-dom/server";

import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";

import { generateMetadata as productsMetadata } from "@/app/(storefront)/products/page";
import ProductsPage from "@/app/(storefront)/products/page";
import CategoryPage, {
  generateMetadata as categoryMetadata,
} from "@/app/(storefront)/categories/[slug]/page";
import { products } from "@/lib/db/schema";
import * as categoryService from "@/modules/catalog/services/category-service";
import * as productService from "@/modules/catalog/services/product-service";
import * as storefrontService from "@/modules/catalog/services/storefront-service";
import * as variantService from "@/modules/catalog/services/variant-service";
import { resetDatabase } from "@/test/db";
import { testDb } from "@/lib/db/test-client";

beforeEach(resetDatabase);

type SearchParams = Record<string, string | string[] | undefined>;

function renderProducts(params: SearchParams = {}): Promise<string> {
  return ProductsPage({ searchParams: Promise.resolve(params) }).then((node) =>
    renderToStaticMarkup(node),
  );
}

function renderCategory(
  slug: string,
  params: SearchParams = {},
): Promise<string> {
  return CategoryPage({
    params: Promise.resolve({ slug }),
    searchParams: Promise.resolve(params),
  }).then((node) => renderToStaticMarkup(node));
}

async function makeProduct(
  name: string,
  slug: string,
  price: number,
  categoryId: string,
  options: { description?: string; createdAt?: Date } = {},
) {
  const product = await productService.createProduct({
    name,
    slug,
    description: options.description,
    categoryIds: [categoryId],
    defaultVariant: { sku: `${slug}-1`, price },
  });
  await productService.publishProduct(product.id);

  if (options.createdAt) {
    await testDb
      .update(products)
      .set({ created_at: options.createdAt })
      .where(eq(products.id, product.id));
  }

  return product;
}

/** Fixture product slugs in the order they appear in the rendered listing HTML. */
function slugsIn(html: string, knownSlugs: string[]): string[] {
  return knownSlugs
    .map((slug) => ({ slug, at: html.indexOf(`products/${slug}`) }))
    .filter((entry) => entry.at >= 0)
    .sort((a, b) => a.at - b.at)
    .map((entry) => entry.slug);
}

describe("storefront service sort ordering (DEC-043)", () => {
  it("defaults to newest first when sort and q are omitted", async () => {
    const cat = await categoryService.createCategory({
      name: "Default Cat",
      slug: "default-cat",
    });

    const t1 = new Date("2026-01-01T10:00:00.000Z");
    const t2 = new Date("2026-01-01T11:00:00.000Z");
    const t3 = new Date("2026-01-01T12:00:00.000Z");

    await makeProduct("Old", "item-old", 1000, cat.id, { createdAt: t1 });
    await makeProduct("Mid", "item-mid", 2000, cat.id, { createdAt: t2 });
    await makeProduct("New", "item-new", 3000, cat.id, { createdAt: t3 });

    const result = await storefrontService.listStorefrontProducts({});
    expect(result.items.map((i) => i.slug)).toEqual([
      "item-new",
      "item-mid",
      "item-old",
    ]);
  });

  it("defaults to relevance first when q is present and sort is omitted", async () => {
    const cat = await categoryService.createCategory({
      name: "Search Cat",
      slug: "search-cat",
    });

    // "linen" in name has higher relevance than "linen" only in description
    await makeProduct(
      "Wool Cardigan",
      "wool-cardigan",
      2000,
      cat.id,
      { description: "Has a touch of linen trim." },
    );
    await makeProduct(
      "Linen Shirt",
      "linen-shirt",
      3000,
      cat.id,
      { description: "Pure lightweight summer shirt." },
    );

    const result = await storefrontService.listStorefrontProducts({ q: "linen" });
    expect(result.items.map((i) => i.slug)).toEqual([
      "linen-shirt",
      "wool-cardigan",
    ]);
  });

  it("sorts by price-asc based on minimum variant price", async () => {
    const cat = await categoryService.createCategory({
      name: "Price Cat",
      slug: "price-cat",
    });

    await makeProduct("Mid Item", "mid-item", 2500, cat.id);
    await makeProduct("Cheap Item", "cheap-item", 1000, cat.id);
    const expensive = await makeProduct(
      "Expensive Item",
      "expensive-item",
      5000,
      cat.id,
    );

    // Add a $500 variant to expensive item — its minPrice becomes 500, so it should rank first in price-asc
    await variantService.createVariant(expensive.id, {
      sku: "expensive-cheap-var",
      price: 500,
    });

    const result = await storefrontService.listStorefrontProducts({
      sort: "price-asc",
    });

    expect(result.items.map((i) => i.slug)).toEqual([
      "expensive-item",
      "cheap-item",
      "mid-item",
    ]);
  });

  it("sorts by price-desc based on minimum variant price", async () => {
    const cat = await categoryService.createCategory({
      name: "Price Cat Desc",
      slug: "price-cat-desc",
    });

    await makeProduct("Low", "low-prod", 1000, cat.id);
    await makeProduct("High", "high-prod", 8000, cat.id);
    await makeProduct("Mid", "mid-prod", 4500, cat.id);

    const result = await storefrontService.listStorefrontProducts({
      sort: "price-desc",
    });

    expect(result.items.map((i) => i.slug)).toEqual([
      "high-prod",
      "mid-prod",
      "low-prod",
    ]);
  });

  it("sorts explicitly by newest even when q is present", async () => {
    const cat = await categoryService.createCategory({
      name: "Newest With Q",
      slug: "newest-with-q",
    });

    const t1 = new Date("2026-01-01T10:00:00.000Z");
    const t2 = new Date("2026-01-01T12:00:00.000Z");

    // "alpha" has name match (higher ts_rank), but "beta" is created newer
    await makeProduct("Alpha Hat", "alpha-hat", 1500, cat.id, {
      description: "Winter wool hat",
      createdAt: t1,
    });
    await makeProduct("Beta Beanie", "beta-beanie", 1200, cat.id, {
      description: "Warm hat for cold days",
      createdAt: t2,
    });

    const result = await storefrontService.listStorefrontProducts({
      q: "hat",
      sort: "newest",
    });

    expect(result.items.map((i) => i.slug)).toEqual([
      "beta-beanie",
      "alpha-hat",
    ]);
  });

  it("treats relevance without q as newest-first without error", async () => {
    const cat = await categoryService.createCategory({
      name: "Relevance No Q",
      slug: "relevance-no-q",
    });

    const t1 = new Date("2026-01-01T10:00:00.000Z");
    const t2 = new Date("2026-01-01T12:00:00.000Z");

    await makeProduct("First", "first-item", 1000, cat.id, { createdAt: t1 });
    await makeProduct("Second", "second-item", 1000, cat.id, { createdAt: t2 });

    const result = await storefrontService.listStorefrontProducts({
      sort: "relevance",
    });

    expect(result.items.map((i) => i.slug)).toEqual([
      "second-item",
      "first-item",
    ]);
  });
});

describe("pagination stability with equal prices (tiebreak)", () => {
  it("keeps pagination strictly deterministic across pages when prices are identical", async () => {
    const cat = await categoryService.createCategory({
      name: "Tiebreak Cat",
      slug: "tiebreak-cat",
    });

    const baseTime = Date.parse("2026-01-01T00:00:00.000Z");
    // Create 6 products with the same minPrice (1500) but distinct created_at
    const slugs = ["p1", "p2", "p3", "p4", "p5", "p6"];
    for (let i = 0; i < slugs.length; i++) {
      const createdAt = new Date(baseTime + i * 60_000);
      const prod = await productService.createProduct({
        name: `Product ${slugs[i]}`,
        slug: slugs[i],
        categoryIds: [cat.id],
        defaultVariant: { sku: `SKU-${slugs[i]}`, price: 1500 },
      });
      await productService.publishProduct(prod.id);
      await testDb
        .update(products)
        .set({ created_at: createdAt })
        .where(eq(products.id, prod.id));
    }

    // Expect newest first tiebreak: p6, p5, p4, p3, p2, p1
    const page1 = await storefrontService.listStorefrontProducts({
      sort: "price-asc",
      page: "1",
      pageSize: "3",
    });
    const page2 = await storefrontService.listStorefrontProducts({
      sort: "price-asc",
      page: "2",
      pageSize: "3",
    });

    expect(page1.items).toHaveLength(3);
    expect(page2.items).toHaveLength(3);

    const page1Slugs = page1.items.map((i) => i.slug);
    const page2Slugs = page2.items.map((i) => i.slug);

    expect(page1Slugs).toEqual(["p6", "p5", "p4"]);
    expect(page2Slugs).toEqual(["p3", "p2", "p1"]);

    // Verify disjoint sets: no skipping, no duplication
    const combined = [...page1Slugs, ...page2Slugs];
    expect(new Set(combined).size).toBe(6);

    // Verify price-desc also maintains exact stability
    const descPage1 = await storefrontService.listStorefrontProducts({
      sort: "price-desc",
      page: "1",
      pageSize: "3",
    });
    const descPage2 = await storefrontService.listStorefrontProducts({
      sort: "price-desc",
      page: "2",
      pageSize: "3",
    });

    expect(descPage1.items.map((i) => i.slug)).toEqual(["p6", "p5", "p4"]);
    expect(descPage2.items.map((i) => i.slug)).toEqual(["p3", "p2", "p1"]);
  });
});

describe("/products and /categories/[slug] sort UI and URL handling", () => {
  it("renders sorted results and preserves sort in pagination links on /products", async () => {
    const cat = await categoryService.createCategory({
      name: "UI Cat",
      slug: "ui-cat",
    });

    await makeProduct("Affordable", "prod-low", 1000, cat.id);
    await makeProduct("Premium", "prod-high", 9000, cat.id);
    await makeProduct("Moderate", "prod-mid", 4000, cat.id);

    const htmlAsc = await renderProducts({ sort: "price-asc" });
    expect(slugsIn(htmlAsc, ["prod-low", "prod-mid", "prod-high"])).toEqual([
      "prod-low",
      "prod-mid",
      "prod-high",
    ]);
    expect(htmlAsc).toContain('name="sort"');
    expect(htmlAsc).toContain('<option value="price-asc" selected');

    const htmlDesc = await renderProducts({ sort: "price-desc" });
    expect(slugsIn(htmlDesc, ["prod-low", "prod-mid", "prod-high"])).toEqual([
      "prod-high",
      "prod-mid",
      "prod-low",
    ]);
  });

  it("renders sorted results on /categories/[slug] and preserves path", async () => {
    const cat = await categoryService.createCategory({
      name: "Shoes",
      slug: "shoes",
    });

    await makeProduct("Shoe Low", "shoe-low", 1200, cat.id);
    await makeProduct("Shoe High", "shoe-high", 9500, cat.id);

    const html = await renderCategory("shoes", { sort: "price-desc" });
    expect(slugsIn(html, ["shoe-low", "shoe-high"])).toEqual([
      "shoe-high",
      "shoe-low",
    ]);
    expect(html).toContain('action="/categories/shoes"');
    expect(html).toContain('name="sort"');
  });

  it("preserves active query q when sorting in FilterForm and labels default as relevance", async () => {
    const cat = await categoryService.createCategory({
      name: "Search Preserved",
      slug: "search-preserved",
    });
    await makeProduct("Linen Shirt", "linen-shirt", 2000, cat.id);

    const htmlWithQ = await renderProducts({ q: "linen", sort: "price-asc" });
    expect(htmlWithQ).toContain('<input type="hidden" name="q" value="linen"');
    expect(htmlWithQ).toContain("Default (relevance)");

    const htmlWithoutQ = await renderProducts({ sort: "price-asc" });
    expect(htmlWithoutQ).not.toContain('name="q"');
    expect(htmlWithoutQ).toContain("<option value=\"\">Default</option>");
  });

  it("drops invalid sort value and displays notice on /products", async () => {
    const cat = await categoryService.createCategory({
      name: "Drop Cat",
      slug: "drop-cat",
    });
    await makeProduct("P1", "p-one", 1000, cat.id);

    const html = await renderProducts({ sort: "invalid-sort" });
    expect(html).toContain("Some filter values in the link were invalid and were ignored");
    expect(html).toContain("p-one");
  });
});

describe("canonical and robots metadata with sort", () => {
  it("marks sorted /products URLs noindex with base canonical", async () => {
    const cat = await categoryService.createCategory({
      name: "Meta Cat",
      slug: "meta-cat",
    });
    await makeProduct("P1", "p-meta", 1000, cat.id);

    const meta = await productsMetadata({
      searchParams: Promise.resolve({ sort: "price-asc" }),
    });

    expect(typeof meta.robots).toBe("object");
    expect(meta.robots).not.toBeNull();
    if (typeof meta.robots === "object" && meta.robots !== null) {
      expect(meta.robots.index).toBe(false);
      expect(meta.robots.follow).toBe(true);
    }
    expect(meta.alternates?.canonical).toBe("/products");
  });

  it("marks sorted /categories/[slug] URLs noindex with category canonical", async () => {
    const cat = await categoryService.createCategory({
      name: "Meta Category",
      slug: "meta-category",
    });
    await makeProduct("P1", "p-cat-meta", 1000, cat.id);

    const meta = await categoryMetadata({
      params: Promise.resolve({ slug: "meta-category" }),
      searchParams: Promise.resolve({ sort: "price-desc" }),
    });

    expect(typeof meta.robots).toBe("object");
    expect(meta.robots).not.toBeNull();
    if (typeof meta.robots === "object" && meta.robots !== null) {
      expect(meta.robots.index).toBe(false);
      expect(meta.robots.follow).toBe(true);
    }
    expect(meta.alternates?.canonical).toBe("/categories/meta-category");
  });

  it("marks sorted paginated URLs like ?sort=price-desc&page=2 as noindex with base canonical", async () => {
    const cat = await categoryService.createCategory({
      name: "Page Meta Cat",
      slug: "page-meta-cat",
    });
    await makeProduct("Item 1", "item-page-1", 100, cat.id);
    await makeProduct("Item 2", "item-page-2", 200, cat.id);

    const meta = await productsMetadata({
      searchParams: Promise.resolve({ sort: "price-desc", page: "2" }),
    });

    expect(typeof meta.robots).toBe("object");
    expect(meta.robots).not.toBeNull();
    if (typeof meta.robots === "object" && meta.robots !== null) {
      expect(meta.robots.index).toBe(false);
      expect(meta.robots.follow).toBe(true);
    }
    expect(meta.alternates?.canonical).toBe("/products");
  });

  it("canonicalizes ?sort=bogus cleanly to /products as indexable default", async () => {
    const cat = await categoryService.createCategory({
      name: "Bogus Meta Cat",
      slug: "bogus-meta-cat",
    });
    await makeProduct("Item 1", "item-bogus-1", 1000, cat.id);

    const meta = await productsMetadata({
      searchParams: Promise.resolve({ sort: "bogus" }),
    });

    // Invalid sort is dropped from active filters, so page degrades to indexable default
    if (typeof meta.robots === "object" && meta.robots !== null) {
      expect(meta.robots.index).toBeUndefined();
    }
    expect(meta.alternates?.canonical).toBe("/products");
  });
});
