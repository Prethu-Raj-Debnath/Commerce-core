import { renderToStaticMarkup } from "react-dom/server";

import { beforeEach, describe, expect, it } from "vitest";

import { generateMetadata as productsMetadata } from "@/app/(storefront)/products/page";
import ProductsPage from "@/app/(storefront)/products/page";
import CategoryPage, {
  generateMetadata as categoryMetadata,
} from "@/app/(storefront)/categories/[slug]/page";
import { productCategories, products, variants } from "@/lib/db/schema";
import * as categoryService from "@/modules/catalog/services/category-service";
import * as productService from "@/modules/catalog/services/product-service";
import * as variantService from "@/modules/catalog/services/variant-service";
import * as inventoryService from "@/modules/inventory/service";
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
  stock?: number,
) {
  const product = await productService.createProduct({
    name,
    slug,
    categoryIds: [categoryId],
    defaultVariant: { sku: `${slug}-1`, price },
  });
  await productService.publishProduct(product.id);
  if (stock !== undefined) {
    const [variant] = await variantService.listVariants(product.id);
    await inventoryService.setQuantity(variant.id, stock);
  }
  return product;
}

/** Fixture product slugs in the order they appear in the rendered listing. */
function namesIn(html: string): string[] {
  return ["cheap-sock", "mid-sock", "fancy-sock", "child-sock"]
    .map((slug) => ({ slug, at: html.indexOf(`products/${slug}`) }))
    .filter((entry) => entry.at >= 0)
    .sort((a, b) => a.at - b.at)
    .map((entry) => entry.slug);
}

async function seedPriceFixtures() {
  const catA = await categoryService.createCategory({
    name: "Cat A",
    slug: "cat-a",
  });
  const catB = await categoryService.createCategory({
    name: "Cat B",
    slug: "cat-b",
  });
  await makeProduct("Cheap Sock", "cheap-sock", 1000, catA.id, 5);
  await makeProduct("Mid Sock", "mid-sock", 2500, catB.id);
  await makeProduct("Fancy Sock", "fancy-sock", 5000, catA.id, 2);
  return { catA, catB };
}

/** Bulk fixture: `Widget NN` at $10 each, published, one variant, one category. */
async function seedWidgets(count: number) {
  const category = await categoryService.createCategory({
    name: "Widgets",
    slug: "widgets",
  });
  const base = Date.parse("2026-01-01T00:00:00.000Z");
  const rows = Array.from({ length: count }, (_, index) => ({
    name: `Widget ${String(index + 1).padStart(2, "0")}`,
    slug: `widget-${index + 1}`,
    status: "published" as const,
    created_at: new Date(base + index * 60_000),
    updated_at: new Date(base + index * 60_000),
  }));
  const inserted = await testDb.insert(products).values(rows).returning();
  await testDb.insert(variants).values(
    inserted.map((product) => ({
      product_id: product.id,
      sku: `W-${product.slug}`,
      price: 1000,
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

describe("/products filters", () => {
  it("applies each filter independently", async () => {
    await seedPriceFixtures();

    expect(namesIn(await renderProducts())).toEqual([
      "fancy-sock",
      "mid-sock",
      "cheap-sock",
    ]);
    // URL prices are major units; the service contract stays minor units.
    expect(namesIn(await renderProducts({ minPrice: "25" }))).toEqual([
      "fancy-sock",
      "mid-sock",
    ]);
    expect(namesIn(await renderProducts({ maxPrice: "25" }))).toEqual([
      "mid-sock",
      "cheap-sock",
    ]);
    expect(namesIn(await renderProducts({ inStock: "true" }))).toEqual([
      "fancy-sock",
      "cheap-sock",
    ]);
    expect(namesIn(await renderProducts({ inStock: "false" }))).toEqual([
      "mid-sock",
    ]);
    expect(namesIn(await renderProducts({ categorySlug: "cat-a" }))).toEqual([
      "fancy-sock",
      "cheap-sock",
    ]);
  });

  it("combines filter dimensions", async () => {
    await seedPriceFixtures();

    expect(
      namesIn(await renderProducts({ minPrice: "25", inStock: "true" })),
    ).toEqual(["fancy-sock"]);
    expect(
      namesIn(await renderProducts({ categorySlug: "cat-a", maxPrice: "25" })),
    ).toEqual(["cheap-sock"]);
  });

  it("keeps descendant products in category filters", async () => {
    const { catA } = await seedPriceFixtures();
    const child = await categoryService.createCategory({
      name: "Child A",
      slug: "child-a",
      parentId: catA.id,
    });
    await makeProduct("Child Sock", "child-sock", 700, child.id, 1);

    const html = await renderProducts({
      categorySlug: "cat-a",
      minPrice: "5",
    });
    expect(namesIn(html)).toEqual([
      "child-sock",
      "fancy-sock",
      "cheap-sock",
    ]);
  });

  it("respects price boundaries and explains contradictory ranges", async () => {
    await seedPriceFixtures();

    expect(
      namesIn(await renderProducts({ minPrice: "25", maxPrice: "25" })),
    ).toEqual(["mid-sock"]);
    expect(namesIn(await renderProducts({ minPrice: "25.50" }))).toEqual([
      "fancy-sock",
    ]);

    const contradictory = await renderProducts({
      minPrice: "50",
      maxPrice: "10",
    });
    expect(contradictory).toContain("Your minimum price is above your");
    expect(namesIn(contradictory)).toEqual([]);
  });

  it("drops invalid and duplicate filter values with a notice", async () => {
    await seedPriceFixtures();

    const invalid = await renderProducts({ minPrice: "abc" });
    expect(invalid).toContain("invalid and were ignored");
    expect(namesIn(invalid)).toEqual([
      "fancy-sock",
      "mid-sock",
      "cheap-sock",
    ]);

    const duplicated = await renderProducts({ minPrice: ["1", "2"] });
    expect(duplicated).toContain("invalid and were ignored");
    expect(namesIn(duplicated)).toEqual([
      "fancy-sock",
      "mid-sock",
      "cheap-sock",
    ]);

    const empty = await renderProducts({ minPrice: "", inStock: "" });
    expect(empty).not.toContain("invalid and were ignored");
    expect(namesIn(empty)).toEqual([
      "fancy-sock",
      "mid-sock",
      "cheap-sock",
    ]);
  });

  it("preserves filters in pagination links and resets page on submit", async () => {
    await seedWidgets(25);

    const page1 = await renderProducts({ minPrice: "10" });
    expect(page1).toContain("Page 1 of 2");
    expect(page1).toContain('href="/products?minPrice=10&amp;page=2"');
    // The GET form has no page field, so changing filters resets to page 1.
    expect(page1).not.toContain('name="page"');

    const beyond = await renderProducts({ minPrice: "10", page: "99" });
    expect(beyond).toContain("No products on this page.");
    expect(beyond).toContain("25 products");
    expect(beyond).toContain('href="/products?minPrice=10"');
    expect(beyond).not.toContain('aria-label="Pagination"');
  });

  it("keeps empty states accurate with filters", async () => {
    await seedPriceFixtures();

    const empty = await renderProducts({ minPrice: "999" });
    expect(empty).toContain("No products match your filters.");
    expect(empty).not.toContain("25 products");
  });
});

describe("/categories/[slug] filters", () => {
  it("keeps the path category active and applies the other filters", async () => {
    await seedPriceFixtures();

    const html = await renderCategory("cat-a", {
      minPrice: "25",
      inStock: "true",
    });
    expect(namesIn(html)).toEqual(["fancy-sock"]);
    // Form posts back to the category path and carries no category field —
    // the current category cannot be discarded by submitting other filters.
    expect(html).toContain('action="/categories/cat-a"');
    expect(html).not.toContain('name="categorySlug"');

    // A categorySlug parameter is ignored on category pages and never echoed.
    const ignored = await renderCategory("cat-a", { categorySlug: "cat-b" });
    expect(namesIn(ignored)).toEqual(["fancy-sock", "cheap-sock"]);
    expect(ignored).not.toContain("categorySlug=");
  });

  it("keeps pagination links inside the category with filters", async () => {
    const category = await seedWidgets(25);

    const page1 = await renderCategory(category.slug, { minPrice: "10" });
    expect(page1).toContain('href="/categories/widgets?minPrice=10&amp;page=2"');
    expect(page1).toContain("Page 1 of 2");
  });
});

describe("filter metadata (DEC-004)", () => {
  it("marks filtered URLs noindex with clean canonicals", async () => {
    await seedPriceFixtures();

    const filtered = await productsMetadata({
      searchParams: Promise.resolve({ minPrice: "25" }),
    });
    expect(typeof filtered.robots).toBe("object");
    expect(filtered.robots).not.toBeNull();
    if (typeof filtered.robots === "object" && filtered.robots !== null) {
      expect(filtered.robots.index).toBe(false);
    }
    expect(filtered.alternates?.canonical).toBe("/products");

    const categoryFiltered = await categoryMetadata({
      params: Promise.resolve({ slug: "cat-a" }),
      searchParams: Promise.resolve({ inStock: "true" }),
    });
    expect(typeof categoryFiltered.robots).toBe("object");
    expect(categoryFiltered.robots).not.toBeNull();
    if (
      typeof categoryFiltered.robots === "object" &&
      categoryFiltered.robots !== null
    ) {
      expect(categoryFiltered.robots.index).toBe(false);
    }
    expect(categoryFiltered.alternates?.canonical).toBe("/categories/cat-a");
  });

  it("leaves unfiltered URLs indexable with self-canonicals", async () => {
    await seedPriceFixtures();

    const plain = await productsMetadata({
      searchParams: Promise.resolve({}),
    });
    if (typeof plain.robots === "object" && plain.robots !== null) {
      expect(plain.robots.index).toBeUndefined();
    }
    expect(plain.alternates?.canonical).toBe("/products");

    const categoryPlain = await categoryMetadata({
      params: Promise.resolve({ slug: "cat-a" }),
      searchParams: Promise.resolve({}),
    });
    if (typeof categoryPlain.robots === "object" && categoryPlain.robots !== null) {
      expect(categoryPlain.robots.index).toBeUndefined();
    }
    expect(categoryPlain.alternates?.canonical).toBe("/categories/cat-a");
  });
});
