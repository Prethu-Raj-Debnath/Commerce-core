import { renderToStaticMarkup } from "react-dom/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

import HomePage from "@/app/(storefront)/page";
import { SiteHeader } from "@/components/storefront/site-header";
import { siteConfig } from "@/lib/config/site";
import { formatPrice } from "@/lib/utils";
import * as categoryService from "@/modules/catalog/services/category-service";
import * as collectionService from "@/modules/catalog/services/collection-service";
import * as productService from "@/modules/catalog/services/product-service";
import * as homepageService from "@/modules/content/services/homepage-service";
import { resetDatabase } from "@/test/db";

// The header's cart badge is covered in site-header.test.ts; here it only needs
// to resolve without a Next request scope.
vi.mock("@/modules/cart/cart-page-session", () => ({
  getCartItemCountForPage: async () => 0,
}));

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

  it("renders default hero when no homepage row is saved", async () => {
    const text = renderPage(await HomePage());

    expect(text).toContain(siteConfig.name);
    expect(text).toContain(siteConfig.description);
  });

  it("renders the hero image when present and the themed band when absent", async () => {
    const themed = renderPage(await HomePage());
    expect(themed).toContain("bg-primary");
    expect(themed).not.toContain("min-h-[22rem]");

    const originalCloudName = process.env.CLOUDINARY_CLOUD_NAME;
    process.env.CLOUDINARY_CLOUD_NAME = "test-cloud";
    try {
      await homepageService.updateHomepageContent({
        heading: "Image Hero",
        heroImage: {
          publicId: "commerce-core/homepage/hero-banner",
          url: "https://res.cloudinary.com/test-cloud/image/upload/v1/hero-banner.jpg",
        },
      });
    } finally {
      if (originalCloudName === undefined) {
        delete process.env.CLOUDINARY_CLOUD_NAME;
      } else {
        process.env.CLOUDINARY_CLOUD_NAME = originalCloudName;
      }
    }

    const withImage = renderPage(await HomePage());
    expect(withImage).toContain("Image Hero");
    expect(withImage).toContain("res.cloudinary.com");
    expect(withImage).toContain("hero-banner.jpg");
    expect(withImage).toContain("min-h-[22rem]");
    expect(withImage).not.toContain("bg-primary");
  });

  it("renders custom hero and featured collection rows (DEC-047)", async () => {
    const col = await collectionService.createCollection({
      name: "Curated Autumn",
      slug: "curated-autumn",
      isPublished: true,
    });
    const { product } = await makePublishedProduct(
      "Autumn Jacket",
      "autumn-jacket",
      8900,
    );
    await collectionService.setCollectionProducts(col.id, [product.id]);

    await homepageService.updateHomepageContent({
      heading: "Autumn Collection 2026",
      subheading: "Handmade warmth for colder months.",
      ctaLabel: "Shop Autumn",
      ctaHref: "/collections/curated-autumn",
      collectionIds: [col.id],
    });

    const text = renderPage(await HomePage());

    // Custom hero
    expect(text).toContain("Autumn Collection 2026");
    expect(text).toContain("Handmade warmth for colder months.");
    expect(text).toContain("Shop Autumn");
    expect(text).toContain('href="/collections/curated-autumn"');

    // Featured collection row
    expect(text).toContain("Curated Autumn");
    expect(text).toContain("View all →");
    expect(text).toContain("Autumn Jacket");
    expect(text).toContain("$89.00");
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
