import { renderToStaticMarkup } from "react-dom/server";

import { beforeEach, describe, expect, it } from "vitest";

import CategoriesPage from "@/app/(storefront)/categories/page";
import CategoryPage, {
  generateMetadata,
} from "@/app/(storefront)/categories/[slug]/page";
import { productCategories, products, variants } from "@/lib/db/schema";
import * as categoryService from "@/modules/catalog/services/category-service";
import * as productService from "@/modules/catalog/services/product-service";
import { resetDatabase } from "@/test/db";
import { testDb } from "@/lib/db/test-client";

beforeEach(resetDatabase);

type SearchParams = Record<string, string | string[] | undefined>;

async function renderCategoryPage(
  slug: string,
  searchParams: SearchParams = {},
): Promise<string> {
  return CategoryPage({
    params: Promise.resolve({ slug }),
    searchParams: Promise.resolve(searchParams),
  }).then((node) => renderToStaticMarkup(node));
}

function metadataFor(slug: string, searchParams: SearchParams = {}) {
  return generateMetadata({
    params: Promise.resolve({ slug }),
    searchParams: Promise.resolve(searchParams),
  });
}

/** notFound() rejects with a Next-managed digest; anything else must fail. */
async function expectNotFound(promise: Promise<unknown>) {
  const error = await promise.then(
    () => null,
    (thrown: unknown) => thrown,
  );
  expect(error).not.toBeNull();
  const digest = String((error as { digest?: string }).digest ?? "");
  expect(digest).toMatch(/NEXT.*(NOT_FOUND|404)/);
}

async function makePublishedProduct(
  slug: string,
  categoryId: string,
  name = `Product ${slug}`,
) {
  const product = await productService.createProduct({
    name,
    slug,
    categoryIds: [categoryId],
    defaultVariant: { sku: `${slug}-1`, price: 1000 },
  });
  await productService.publishProduct(product.id);
  return product;
}

/**
 * Bulk fixture: products 01..N published in the given category, each with one
 * variant, `created_at` set so "Product 01" is the oldest. Inserted directly
 * for speed; read semantics are covered by storefront-service tests.
 */
async function seedProducts(count: number, categoryId: string) {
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
      category_id: categoryId,
    })),
  );
}

describe("/categories page", () => {
  it("renders the category hierarchy with parent-to-child navigation", async () => {
    const apparel = await categoryService.createCategory({
      name: "Apparel",
      slug: "apparel",
    });
    const tshirts = await categoryService.createCategory({
      name: "T-Shirts",
      slug: "t-shirts",
      parentId: apparel.id,
    });
    await categoryService.createCategory({
      name: "Graphic Tees",
      slug: "graphic-tees",
      parentId: tshirts.id,
    });

    const html = renderToStaticMarkup(await CategoriesPage());

    expect(html).toContain('href="/categories/apparel"');
    expect(html).toContain('href="/categories/t-shirts"');
    expect(html).toContain('href="/categories/graphic-tees"');
    // Nested lists render parents before their children.
    const positions = ["apparel", "t-shirts", "graphic-tees"].map((slug) =>
      html.indexOf(`href="/categories/${slug}"`),
    );
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });

  it("shows an empty state when no categories exist", async () => {
    const html = renderToStaticMarkup(await CategoriesPage());
    expect(html).toContain("No categories yet.");
  });
});

describe("/categories/[slug] page", () => {
  it("renders a known category with its products", async () => {
    const category = await categoryService.createCategory({
      name: "Apparel",
      slug: "apparel",
    });
    await makePublishedProduct("linen-shirt", category.id, "Linen Shirt");

    const html = await renderCategoryPage("apparel");

    expect(html).toContain("<h1");
    expect(html).toContain("Apparel");
    expect(html).toContain("Linen Shirt");
    expect(html).toContain("1 product");
    expect(html).not.toContain("No products to show yet.");
  });

  it("lists products from descendant categories in a parent listing", async () => {
    const parent = await categoryService.createCategory({
      name: "Apparel",
      slug: "apparel",
    });
    const child = await categoryService.createCategory({
      name: "T-Shirts",
      slug: "t-shirts",
      parentId: parent.id,
    });
    await makePublishedProduct("parent-item", parent.id, "Parent Item");
    await makePublishedProduct("child-item", child.id, "Child Item");

    const underParent = await renderCategoryPage("apparel");
    expect(underParent).toContain("Parent Item");
    expect(underParent).toContain("Child Item");

    const underChild = await renderCategoryPage("t-shirts");
    expect(underChild).toContain("Child Item");
    expect(underChild).not.toContain("Parent Item");
    expect(underChild).toContain("1 product");
  });

  it("returns 404 for unknown category slugs", async () => {
    await expectNotFound(renderCategoryPage("unknown"));
    await expectNotFound(metadataFor("unknown"));
  });

  it("paginates consistently with the products listing", async () => {
    const category = await categoryService.createCategory({
      name: "Apparel",
      slug: "apparel",
    });
    await seedProducts(25, category.id);

    const page1 = await renderCategoryPage("apparel");
    expect(page1).toContain("Product 25");
    expect(page1).not.toContain("Product 01");
    expect(page1).toContain("25 products");
    expect(page1).toContain("Page 1 of 2");
    expect(page1).toContain('href="/categories/apparel?page=2"');

    const page2 = await renderCategoryPage("apparel", { page: "2" });
    expect(page2).toContain("Product 01");
    expect(page2).not.toContain("Product 25");
    expect(page2).toContain("Page 2 of 2");
    expect(page2).toContain('href="/categories/apparel"');

    for (const bad of ["abc", "0", "-1"]) {
      const html = await renderCategoryPage("apparel", { page: bad });
      expect(html).toContain("Page 1 of 2");
      expect(html).toContain("Product 25");
    }
  });

  it("handles empty categories and pages beyond the last one", async () => {
    const empty = await categoryService.createCategory({
      name: "Empty",
      slug: "empty",
    });
    const emptyHtml = await renderCategoryPage("empty");
    expect(emptyHtml).toContain("No products to show yet.");
    expect(emptyHtml).not.toContain('aria-label="Pagination"');

    const category = await categoryService.createCategory({
      name: "Apparel",
      slug: "apparel",
    });
    await seedProducts(25, category.id);

    const beyond = await renderCategoryPage("apparel", { page: "99" });
    expect(beyond).toContain("No products on this page.");
    expect(beyond).toContain("25 products");
    expect(beyond).toContain('href="/categories/apparel"');
    expect(beyond).not.toContain("Page 99 of 2");
    expect(beyond).not.toContain('aria-label="Pagination"');
  });

  it("sets category metadata and DEC-004 canonical URLs", async () => {
    const category = await categoryService.createCategory({
      name: "Apparel",
      slug: "apparel",
    });
    await seedProducts(25, category.id);

    const first = await metadataFor("apparel");
    expect(first.title).toBe("Apparel");
    expect(first.description).toBe("Browse products in Apparel.");
    expect(first.alternates?.canonical).toBe("/categories/apparel");

    const second = await metadataFor("apparel", { page: "2" });
    expect(second.title).toBe("Apparel — Page 2");
    expect(second.alternates?.canonical).toBe("/categories/apparel?page=2");

    const beyond = await metadataFor("apparel", { page: "99" });
    expect(beyond.title).toBe("Apparel");
    expect(beyond.alternates?.canonical).toBe("/categories/apparel");
  });
});
