import { describe, expect, it } from "vitest";

import {
  altTextFor,
  buildSku,
  isImageFile,
  MAX_SKU_LENGTH,
  sortImageFiles,
  TECH_CATEGORIES,
  TECH_COLLECTIONS,
  TECH_HOMEPAGE,
  TECH_PRODUCTS,
} from "../../../scripts/tech-catalog";

describe("tech catalog data invariants", () => {
  it("contains exactly 19 products and 56 variants", () => {
    expect(TECH_PRODUCTS).toHaveLength(19);
    const totalVariants = TECH_PRODUCTS.reduce(
      (sum, product) => sum + product.variants.length,
      0,
    );
    expect(totalVariants).toBe(56);
  });

  it("uses unique, valid slugs for all categories, products, and collections", () => {
    const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

    const categorySlugs = TECH_CATEGORIES.map((c) => c.slug);
    expect(new Set(categorySlugs).size).toBe(categorySlugs.length);
    for (const slug of categorySlugs) {
      expect(slug).toMatch(slugPattern);
    }

    const productSlugs = TECH_PRODUCTS.map((p) => p.slug);
    expect(new Set(productSlugs).size).toBe(productSlugs.length);
    for (const slug of productSlugs) {
      expect(slug).toMatch(slugPattern);
    }

    const collectionSlugs = TECH_COLLECTIONS.map((c) => c.slug);
    expect(new Set(collectionSlugs).size).toBe(collectionSlugs.length);
    for (const slug of collectionSlugs) {
      expect(slug).toMatch(slugPattern);
    }
  });

  it("uses globally unique SKUs within the max SKU length", () => {
    const skus = TECH_PRODUCTS.flatMap((p) => p.variants.map((v) => v.sku));
    expect(new Set(skus).size).toBe(skus.length);
    for (const sku of skus) {
      expect(sku.length).toBeGreaterThan(0);
      expect(sku.length).toBeLessThanOrEqual(MAX_SKU_LENGTH);
      expect(sku).toMatch(/^[A-Z0-9-]+$/);
    }
  });

  it("has valid option combinations, positive integer prices, and non-negative integer stock", () => {
    for (const product of TECH_PRODUCTS) {
      expect(product.description.length).toBeGreaterThan(20);
      expect(product.description.length).toBeLessThanOrEqual(5000);

      const seenCombos = new Set<string>();
      for (const variant of product.variants) {
        expect(variant.optionValues).toHaveLength(product.options.length);
        variant.optionValues.forEach((value, idx) => {
          expect(product.options[idx]?.values).toContain(value);
        });

        const comboKey = variant.optionValues.join("|");
        expect(seenCombos.has(comboKey)).toBe(false);
        seenCombos.add(comboKey);

        expect(Number.isInteger(variant.price)).toBe(true);
        expect(variant.price).toBeGreaterThan(0);

        expect(Number.isInteger(variant.stock)).toBe(true);
        expect(variant.stock).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it("links every product category and collection product slug to an existing entry", () => {
    const categorySlugs = new Set(TECH_CATEGORIES.map((c) => c.slug));
    const productSlugs = new Set(TECH_PRODUCTS.map((p) => p.slug));
    const collectionSlugs = new Set(TECH_COLLECTIONS.map((c) => c.slug));

    for (const product of TECH_PRODUCTS) {
      expect(categorySlugs.has(product.categorySlug)).toBe(true);
    }

    for (const collection of TECH_COLLECTIONS) {
      for (const slug of collection.productSlugs) {
        expect(productSlugs.has(slug)).toBe(true);
      }
    }

    for (const slug of TECH_HOMEPAGE.featuredCollectionSlugs) {
      expect(collectionSlugs.has(slug)).toBe(true);
    }
  });

  it('sets Lumen X1 "512GB" + "Titanium Silver" stock to 0', () => {
    const lumen = TECH_PRODUCTS.find((p) => p.slug === "lumen-x1");
    expect(lumen).toBeDefined();
    const outOfStockVariant = lumen?.variants.find(
      (v) =>
        v.optionValues[0] === "512GB" &&
        v.optionValues[1] === "Titanium Silver",
    );
    expect(outOfStockVariant).toBeDefined();
    expect(outOfStockVariant?.stock).toBe(0);
  });
});

describe("tech catalog helpers", () => {
  it("builds uppercase hyphenated SKUs", () => {
    expect(buildSku("novabook-pro-14", ["64GB / 2TB", "Silver"])).toBe(
      "NOVABOOK-PRO-14-64GB-2TB-SILVER",
    );
  });

  it("formats alt text for primary and secondary views", () => {
    expect(altTextFor("Bolt Buddy", 1)).toBe("Bolt Buddy");
    expect(altTextFor("Bolt Buddy", 2)).toBe("Bolt Buddy - view 2");
  });

  it("identifies supported image files and sorts numerically before alphabetically", () => {
    expect(isImageFile("1.png")).toBe(true);
    expect(isImageFile("2.JPG")).toBe(true);
    expect(isImageFile("README.md")).toBe(false);
    expect(isImageFile(".DS_Store")).toBe(false);

    expect(
      sortImageFiles(["10.jpg", "2.png", "1.webp", "notes.txt", "b.jpg", "a.jpg"]),
    ).toEqual(["1.webp", "2.png", "10.jpg", "a.jpg", "b.jpg"]);
  });
});
