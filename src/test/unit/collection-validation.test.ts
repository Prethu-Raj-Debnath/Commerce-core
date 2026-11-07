import { describe, expect, it } from "vitest";

import {
  createCollectionSchema,
  setCollectionProductsSchema,
  updateCollectionSchema,
} from "@/modules/catalog/collection-validation";
import {
  STOREFRONT_SORT_OPTIONS,
  storefrontSortSchema,
} from "@/modules/catalog/validation";

describe("collection validation schemas", () => {
  describe("createCollectionSchema", () => {
    it("accepts valid collection inputs", () => {
      const valid = {
        name: "Summer Picks",
        slug: "summer-picks",
        description: "Curated summer products.",
        isPublished: true,
      };
      const parsed = createCollectionSchema.safeParse(valid);
      expect(parsed.success).toBe(true);
      if (parsed.success) {
        expect(parsed.data.name).toBe("Summer Picks");
        expect(parsed.data.slug).toBe("summer-picks");
        expect(parsed.data.isPublished).toBe(true);
      }
    });

    it("defaults isPublished to false", () => {
      const parsed = createCollectionSchema.parse({
        name: "Autumn Picks",
        slug: "autumn-picks",
      });
      expect(parsed.isPublished).toBe(false);
      expect(parsed.description).toBeUndefined();
    });

    it("rejects empty, invalid, or uppercase slugs", () => {
      const badSlugs = [
        "",
        "   ",
        "Summer Picks",
        "summer_picks",
        "-summer",
        "summer-",
        "summer--picks",
        "SUMMER",
      ];
      for (const slug of badSlugs) {
        const result = createCollectionSchema.safeParse({
          name: "Test",
          slug,
        });
        expect(result.success).toBe(false);
      }
    });

    it("rejects blank or oversized names", () => {
      expect(
        createCollectionSchema.safeParse({ name: "", slug: "valid-slug" })
          .success,
      ).toBe(false);
      expect(
        createCollectionSchema.safeParse({
          name: "a".repeat(121),
          slug: "valid-slug",
        }).success,
      ).toBe(false);
    });

    it("rejects oversized descriptions", () => {
      expect(
        createCollectionSchema.safeParse({
          name: "Valid",
          slug: "valid",
          description: "a".repeat(5001),
        }).success,
      ).toBe(false);
    });
  });

  describe("updateCollectionSchema", () => {
    it("accepts partial updates", () => {
      expect(
        updateCollectionSchema.safeParse({ name: "New Name" }).success,
      ).toBe(true);
      expect(
        updateCollectionSchema.safeParse({ isPublished: true }).success,
      ).toBe(true);
      expect(
        updateCollectionSchema.safeParse({ slug: "new-slug" }).success,
      ).toBe(true);
      expect(
        updateCollectionSchema.safeParse({ description: null }).success,
      ).toBe(true);
    });

    it("rejects empty object update", () => {
      const result = updateCollectionSchema.safeParse({});
      expect(result.success).toBe(false);
    });
  });

  describe("setCollectionProductsSchema", () => {
    it("accepts valid list of up to 200 unique UUIDs", () => {
      const validUuids = Array.from({ length: 50 }, (_, i) =>
        `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
      );
      const result = setCollectionProductsSchema.safeParse({
        productIds: validUuids,
      });
      expect(result.success).toBe(true);
    });

    it("accepts empty productIds array", () => {
      const result = setCollectionProductsSchema.safeParse({ productIds: [] });
      expect(result.success).toBe(true);
    });

    it("rejects duplicate product IDs", () => {
      const id = "11111111-1111-4111-8111-111111111111";
      const result = setCollectionProductsSchema.safeParse({
        productIds: [id, id],
      });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0].message).toContain("duplicates");
      }
    });

    it("rejects more than 200 products", () => {
      const oversized = Array.from({ length: 201 }, (_, i) =>
        `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
      );
      const result = setCollectionProductsSchema.safeParse({
        productIds: oversized,
      });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0].message).toContain("200 products");
      }
    });

    it("rejects non-uuid strings", () => {
      const result = setCollectionProductsSchema.safeParse({
        productIds: ["not-a-uuid"],
      });
      expect(result.success).toBe(false);
    });
  });
});

describe("STOREFRONT_SORT_OPTIONS with featured", () => {
  it("includes featured in STOREFRONT_SORT_OPTIONS and validates successfully", () => {
    expect(STOREFRONT_SORT_OPTIONS).toContain("featured");
    expect(storefrontSortSchema.safeParse("featured").success).toBe(true);
  });
});
