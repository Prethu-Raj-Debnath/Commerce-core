import { renderToStaticMarkup } from "react-dom/server";

import { beforeEach, describe, expect, it } from "vitest";

import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import { metadata as homeMetadata } from "@/app/(storefront)/page";
import ProductPage from "@/app/(storefront)/products/[slug]/page";
import { generateMetadata as productsMetadata } from "@/app/(storefront)/products/page";
import { productImages, productCategories, products, variants } from "@/lib/db/schema";
import { siteConfig } from "@/lib/config/site";
import * as categoryService from "@/modules/catalog/services/category-service";
import * as collectionService from "@/modules/catalog/services/collection-service";
import * as productService from "@/modules/catalog/services/product-service";
import * as variantService from "@/modules/catalog/services/variant-service";
import * as inventoryService from "@/modules/inventory/service";
import { resetDatabase } from "@/test/db";
import { testDb } from "@/lib/db/test-client";

beforeEach(resetDatabase);

function absolute(path: string): string {
  return new URL(path, siteConfig.url).toString();
}

async function makePublishedProduct(
  slug: string,
  options: { name?: string; price?: number; categoryId?: string; description?: string; stock?: number } = {},
) {
  const categoryId =
    options.categoryId ??
    (await categoryService.createCategory({ name: `Cat ${slug}`, slug: `${slug}-cat` }))
      .id;
  const product = await productService.createProduct({
    name: options.name ?? `Product ${slug}`,
    slug,
    description: options.description,
    categoryIds: [categoryId],
    defaultVariant: { sku: `${slug}-1`, price: options.price ?? 2500 },
  });
  await productService.publishProduct(product.id);
  if (options.stock !== undefined) {
    const [variant] = await variantService.listVariants(product.id);
    await inventoryService.setQuantity(variant.id, options.stock);
  }
  return product;
}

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

async function seedBulkProducts(count: number, categoryId: string) {
  const base = Date.parse("2026-01-01T00:00:00.000Z");
  const rows = Array.from({ length: count }, (_, index) => ({
    name: `Bulk Item ${index + 1}`,
    slug: `bulk-${index + 1}`,
    status: "published" as const,
    created_at: new Date(base + index * 60_000),
    updated_at: new Date(base + index * 60_000),
  }));
  const inserted = await testDb.insert(products).values(rows).returning();
  await testDb.insert(variants).values(
    inserted.map((product) => ({
      product_id: product.id,
      sku: `BULK-${product.slug}`,
      price: 1000,
    })),
  );
  await testDb.insert(productCategories).values(
    inserted.map((product) => ({
      product_id: product.id,
      category_id: categoryId,
    })),
  );
}

function renderProductPage(slug: string): Promise<string> {
  return ProductPage({ params: Promise.resolve({ slug }) }).then((node) =>
    renderToStaticMarkup(node),
  );
}

function extractJsonLd(html: string): Record<string, unknown> {
  const match = html.match(
    /<script type="application\/ld\+json">([\s\S]*?)<\/script>/,
  );
  if (!match) {
    throw new Error("No JSON-LD script found in the rendered page.");
  }
  return JSON.parse(match[1]) as Record<string, unknown>;
}

describe("sitemap", () => {
  it("lists only canonical, publicly visible URLs", async () => {
    const category = await categoryService.createCategory({
      name: "Apparel",
      slug: "apparel",
    });
    await categoryService.createCategory({
      name: "Sale",
      slug: "sale",
      parentId: category.id,
    });
    await makePublishedProduct("visible-shirt", { categoryId: category.id });
    await productService.createProduct({ name: "Draft", slug: "draft-shirt" });
    const disabled = await makePublishedProduct("disabled-shirt", {
      categoryId: category.id,
    });
    await productService.updateProduct(disabled.id, { isDisabled: true });
    const gone = await makePublishedProduct("gone-shirt", {
      categoryId: category.id,
    });
    await productService.deleteProduct(gone.id);

    await collectionService.createCollection({
      name: "Summer Picks",
      slug: "summer-picks",
      isPublished: true,
    });
    await collectionService.createCollection({
      name: "Draft Picks",
      slug: "draft-picks",
      isPublished: false,
    });

    const urls = (await sitemap()).map((entry) => entry.url);

    expect(urls).toContain(absolute("/"));
    expect(urls).toContain(absolute("/products"));
    expect(urls).toContain(absolute("/categories"));
    expect(urls).toContain(absolute("/categories/apparel"));
    expect(urls).toContain(absolute("/categories/sale"));
    expect(urls).toContain(absolute("/collections"));
    expect(urls).toContain(absolute("/collections/summer-picks"));
    expect(urls).toContain(absolute("/products/visible-shirt"));

    expect(urls).not.toContain(absolute("/collections/draft-picks"));
    expect(urls).not.toContain(absolute("/products/draft-shirt"));
    expect(urls).not.toContain(absolute("/products/disabled-shirt"));
    expect(urls).not.toContain(absolute("/products/gone-shirt"));

    // No pagination, search, or filtered variants.
    expect(urls.some((url) => url.includes("page="))).toBe(false);
    expect(urls.some((url) => url.includes("q="))).toBe(false);
    expect(urls.some((url) => url.includes("minPrice"))).toBe(false);
    expect(urls.every((url) => url.startsWith(siteConfig.url))).toBe(true);
  });

  it("walks every product page so no product needs pagination to be found", async () => {
    const category = await categoryService.createCategory({
      name: "Bulk",
      slug: "bulk-cat",
    });
    await seedBulkProducts(105, category.id);

    const entries = await sitemap();
    const productUrls = entries.filter((entry) =>
      entry.url.includes("/products/bulk-"),
    );

    expect(productUrls).toHaveLength(105);
    expect(new Set(productUrls.map((entry) => entry.url)).size).toBe(105);
    expect(productUrls.map((entry) => entry.url)).toContain(
      absolute("/products/bulk-105"),
    );
  });
});

describe("robots", () => {
  it("permits the storefront, disallows private paths, and references the sitemap", () => {
    const policy = robots();

    expect(policy.sitemap).toBe(absolute("/sitemap.xml"));

    const rule = Array.isArray(policy.rules) ? policy.rules[0] : policy.rules;
    expect(rule.userAgent).toBe("*");
    expect(rule.allow).toBe("/");

    const disallow = Array.isArray(rule.disallow)
      ? rule.disallow
      : [rule.disallow];
    expect(disallow).toContain("/admin");
    expect(disallow).toContain("/api/");
    expect(disallow).not.toContain("/products");
    expect(disallow).not.toContain("/categories");
    expect(disallow).not.toContain("/search");
  });
});

describe("product JSON-LD", () => {
  it("emits an accurate single-variant offer with canonical URL, images, and stock", async () => {
    const product = await makePublishedProduct("linen-shirt", {
      name: "Linen Shirt",
      description: "A linen shirt for warm days.",
      price: 2500,
      stock: 3,
    });
    const imageA = await insertImage(product.id, 0);
    const imageB = await insertImage(product.id, 1);

    const jsonLd = extractJsonLd(await renderProductPage("linen-shirt"));

    expect(jsonLd["@context"]).toBe("https://schema.org");
    expect(jsonLd["@type"]).toBe("Product");
    expect(jsonLd.name).toBe("Linen Shirt");
    expect(jsonLd.description).toBe("A linen shirt for warm days.");
    expect(jsonLd.url).toBe(absolute("/products/linen-shirt"));
    expect(jsonLd.image).toEqual([imageA.url, imageB.url]);

    const offers = jsonLd.offers as Record<string, unknown>;
    expect(offers["@type"]).toBe("Offer");
    expect(offers.price).toBe("25.00");
    expect(offers.priceCurrency).toBe(siteConfig.currency.code);
    expect(offers.availability).toBe("https://schema.org/InStock");
    expect(offers.url).toBe(absolute("/products/linen-shirt"));
  });

  it("uses an aggregate offer for products with differing variant prices", async () => {
    const product = await makePublishedProduct("mug", {
      name: "Mug",
      price: 1000,
    });
    await variantService.createVariant(product.id, {
      sku: "mug-2",
      price: 5000,
    });
    const [first] = await variantService.listVariants(product.id);
    await inventoryService.setQuantity(first.id, 4);

    const jsonLd = extractJsonLd(await renderProductPage("mug"));
    const offers = jsonLd.offers as Record<string, unknown>;

    expect(offers["@type"]).toBe("AggregateOffer");
    expect(offers.lowPrice).toBe("10.00");
    expect(offers.highPrice).toBe("50.00");
    expect(offers.offerCount).toBe(2);
    expect(offers.priceCurrency).toBe(siteConfig.currency.code);
    expect(offers.availability).toBe("https://schema.org/InStock");
  });

  it("reports out of stock only when no variant is in stock", async () => {
    const product = await makePublishedProduct("sold-out", { price: 1000 });
    await variantService.createVariant(product.id, {
      sku: "sold-out-2",
      price: 2000,
    });

    const jsonLd = extractJsonLd(await renderProductPage("sold-out"));
    const offers = jsonLd.offers as Record<string, unknown>;

    expect(offers["@type"]).toBe("AggregateOffer");
    expect(offers.availability).toBe("https://schema.org/OutOfStock");
    // Inventory quantities are never exposed.
    expect(JSON.stringify(jsonLd)).not.toContain("quantity");
  });

  it("omits fields the catalog cannot substantiate", async () => {
    await makePublishedProduct("plain", { name: "Plain" });

    const jsonLd = extractJsonLd(await renderProductPage("plain"));

    expect(jsonLd.image).toBeUndefined();
    expect(jsonLd.description).toBeUndefined();
    expect(jsonLd.brand).toBeUndefined();
    expect(jsonLd.sku).toBeUndefined();
    expect(jsonLd.aggregateRating).toBeUndefined();
  });

  it("escapes product text so it cannot break out of the script element", async () => {
    const hostile = 'Sneaky </script><script>alert("x")</script> Shirt';
    await makePublishedProduct("hostile", { name: hostile, price: 1000 });

    const html = await renderProductPage("hostile");

    expect(html).not.toContain("<script>alert");
    expect(html).toContain("\\u003c/script");

    const jsonLd = extractJsonLd(html);
    expect(jsonLd.name).toBe(hostile);
  });
});

describe("canonical policy", () => {
  it("canonicalizes a valid category-only filter to the equivalent category URL", async () => {
    const category = await categoryService.createCategory({
      name: "Apparel",
      slug: "apparel",
    });
    await seedBulkProducts(25, category.id);

    const firstPage = await productsMetadata({
      searchParams: Promise.resolve({ categorySlug: "apparel" }),
    });
    expect(typeof firstPage.robots).toBe("object");
    expect(firstPage.robots).not.toBeNull();
    if (typeof firstPage.robots === "object" && firstPage.robots !== null) {
      expect(firstPage.robots.index).toBe(false);
    }
    expect(firstPage.alternates?.canonical).toBe("/categories/apparel");

    const secondPage = await productsMetadata({
      searchParams: Promise.resolve({ categorySlug: "apparel", page: "2" }),
    });
    expect(secondPage.alternates?.canonical).toBe(
      "/categories/apparel?page=2",
    );
  });

  it("falls back to the listing URL for invalid categories and mixed filters", async () => {
    const category = await categoryService.createCategory({
      name: "Apparel",
      slug: "apparel",
    });
    await seedBulkProducts(3, category.id);

    const unknownCategory = await productsMetadata({
      searchParams: Promise.resolve({ categorySlug: "nope" }),
    });
    expect(typeof unknownCategory.robots).toBe("object");
    expect(unknownCategory.robots).not.toBeNull();
    if (
      typeof unknownCategory.robots === "object" &&
      unknownCategory.robots !== null
    ) {
      expect(unknownCategory.robots.index).toBe(false);
    }
    expect(unknownCategory.alternates?.canonical).toBe("/products");

    const mixed = await productsMetadata({
      searchParams: Promise.resolve({ categorySlug: "apparel", minPrice: "5" }),
    });
    expect(mixed.alternates?.canonical).toBe("/products");
  });

  it("gives the homepage a canonical URL", () => {
    expect(homeMetadata.alternates?.canonical).toBe("/");
  });
});
