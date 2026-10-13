import { renderToStaticMarkup } from "react-dom/server";

import { beforeEach, describe, expect, it } from "vitest";

import HomePage from "@/app/(storefront)/page";
import { SiteHeader } from "@/components/storefront/site-header";
import { formatPrice } from "@/lib/utils";
import * as categoryService from "@/modules/catalog/services/category-service";
import * as productService from "@/modules/catalog/services/product-service";
import { resetDatabase } from "@/test/db";

beforeEach(resetDatabase);

/**
 * Server Components are async functions returning React elements, so the
 * awaited tree renders like any other element tree — no Next runtime, renderer
 * mock, or new test dependency needed.
 */
function renderPage(node: React.ReactNode): string {
  return renderToStaticMarkup(node);
}

async function makePublishedProduct(name: string, slug: string, price: number) {
  const category = await categoryService.createCategory({
    name: `Category ${slug}`,
    slug: `${slug}-cat`,
  });
  const product = await productService.createProduct({
    name,
    slug,
    categoryIds: [category.id],
    defaultVariant: { sku: `${slug}-1`, price },
  });
  await productService.publishProduct(product.id);
  return { category, product };
}

describe("storefront homepage", () => {
  it("renders explicit empty states when the catalog is empty", async () => {
    const text = renderPage(await HomePage());

    expect(text).toContain("No categories yet.");
    expect(text).toContain("No products to show yet.");
  });

  it("renders category entry points and latest products from the catalog", async () => {
    const { category } = await makePublishedProduct(
      "Linen Shirt",
      "linen-shirt",
      2500,
    );

    const text = renderPage(await HomePage());

    expect(text).toContain(category.name);
    expect(text).toContain("Linen Shirt");
    expect(text).toContain("$25.00");
    expect(text).not.toContain("No products to show yet.");
    expect(text).not.toContain("No categories yet.");
  });
});

describe("storefront category navigation", () => {
  it("lists top-level categories and hides nested ones", async () => {
    const parent = await categoryService.createCategory({
      name: "Apparel",
      slug: "apparel",
    });
    await categoryService.createCategory({
      name: "T-Shirts",
      slug: "t-shirts",
      parentId: parent.id,
    });

    const text = renderPage(await SiteHeader());

    expect(text).toContain("Commerce-Core");
    expect(text).toContain("Apparel");
    expect(text).not.toContain("T-Shirts");
  });

  it("renders the brand without a nav when no categories exist", async () => {
    const text = renderPage(await SiteHeader());

    expect(text).toContain("Commerce-Core");
  });
});

describe("formatPrice", () => {
  it("formats integer minor units with the site currency (DEC-020)", () => {
    expect(formatPrice(0)).toBe("$0.00");
    expect(formatPrice(2500)).toBe("$25.00");
    expect(formatPrice(1234567)).toBe("$12,345.67");
  });
});
