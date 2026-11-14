import { sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { destroy, getCloudinary } = vi.hoisted(() => ({
  destroy: vi.fn(),
  getCloudinary: vi.fn(),
}));

vi.mock("@/lib/cloudinary/client", () => ({ getCloudinary }));

import { BadRequestError } from "@/lib/api/errors";
import { siteConfig } from "@/lib/config/site";
import { db } from "@/lib/db/client";
import * as categoryService from "@/modules/catalog/services/category-service";
import * as collectionService from "@/modules/catalog/services/collection-service";
import * as productService from "@/modules/catalog/services/product-service";
import * as homepageService from "@/modules/content/services/homepage-service";
import { resetDatabase } from "@/test/db";

const originalCloudName = process.env.CLOUDINARY_CLOUD_NAME;
const cloudName = "test-cloud";

beforeEach(async () => {
  process.env.CLOUDINARY_CLOUD_NAME = cloudName;
  destroy.mockReset();
  destroy.mockResolvedValue({ result: "ok" });
  getCloudinary.mockReset();
  getCloudinary.mockReturnValue({ uploader: { destroy } });
  await resetDatabase();
});

afterAll(() => {
  if (originalCloudName === undefined) {
    delete process.env.CLOUDINARY_CLOUD_NAME;
  } else {
    process.env.CLOUDINARY_CLOUD_NAME = originalCloudName;
  }
});

async function makeProduct(name: string, slug: string, publish = true) {
  const cat = await categoryService.createCategory({
    name: "Cat " + slug,
    slug: "cat-" + slug,
  });
  const product = await productService.createProduct({
    name,
    slug,
    categoryIds: [cat.id],
    defaultVariant: { sku: `${slug}-sku`, price: 1500 },
  });
  if (publish) {
    await productService.publishProduct(product.id);
  }
  return product;
}

describe("homepage-service (DEC-047)", () => {
  describe("getHomepageContentAdmin", () => {
    it("returns defaults from siteConfig when no row exists", async () => {
      const result = await homepageService.getHomepageContentAdmin();

      expect(result.hero.heading).toBe(siteConfig.name);
      expect(result.hero.subheading).toBe(siteConfig.description);
      expect(result.hero.ctaLabel).toBeNull();
      expect(result.hero.ctaHref).toBeNull();
      expect(result.hero.updatedAt).toBeNull();
      expect(result.featuredCollections).toEqual([]);

      // Top-level alias properties match hero
      expect(result.heading).toBe(siteConfig.name);
      expect(result.subheading).toBe(siteConfig.description);
      expect(result.ctaLabel).toBeNull();
      expect(result.ctaHref).toBeNull();
    });
  });

  describe("updateHomepageContent", () => {
    it("persists hero content and replaces featured collections", async () => {
      const col1 = await collectionService.createCollection({
        name: "Summer Picks",
        slug: "summer-picks",
        isPublished: true,
      });
      const col2 = await collectionService.createCollection({
        name: "Winter Warmers",
        slug: "winter-warmers",
        isPublished: false,
      });

      await homepageService.updateHomepageContent({
        heading: "Seasonal Refresh",
        subheading: "Discover our handpicked seasonal collections.",
        ctaLabel: "Shop Summer",
        ctaHref: "/collections/summer-picks",
        collectionIds: [col1.id, col2.id],
      });

      const updated = await homepageService.getHomepageContentAdmin();

      expect(updated.hero.heading).toBe("Seasonal Refresh");
      expect(updated.hero.subheading).toBe(
        "Discover our handpicked seasonal collections.",
      );
      expect(updated.hero.ctaLabel).toBe("Shop Summer");
      expect(updated.hero.ctaHref).toBe("/collections/summer-picks");
      expect(updated.hero.updatedAt).toBeInstanceOf(Date);

      expect(updated.featuredCollections).toHaveLength(2);
      expect(updated.featuredCollections[0]).toEqual({
        id: col1.id,
        name: "Summer Picks",
        slug: "summer-picks",
        isPublished: true,
        sortOrder: 0,
      });
      expect(updated.featuredCollections[1]).toEqual({
        id: col2.id,
        name: "Winter Warmers",
        slug: "winter-warmers",
        isPublished: false,
        sortOrder: 1,
      });
    });

    it("enforces replacement semantics on subsequent updates", async () => {
      const col1 = await collectionService.createCollection({
        name: "Col 1",
        slug: "col-1",
      });
      const col2 = await collectionService.createCollection({
        name: "Col 2",
        slug: "col-2",
      });
      const col3 = await collectionService.createCollection({
        name: "Col 3",
        slug: "col-3",
      });

      // First save [col1, col2]
      await homepageService.updateHomepageContent({
        heading: "Initial",
        collectionIds: [col1.id, col2.id],
      });

      let admin = await homepageService.getHomepageContentAdmin();
      expect(admin.featuredCollections.map((c) => c.id)).toEqual([
        col1.id,
        col2.id,
      ]);

      // Second save replaces with [col3]
      await homepageService.updateHomepageContent({
        heading: "Updated",
        collectionIds: [col3.id],
      });

      admin = await homepageService.getHomepageContentAdmin();
      expect(admin.featuredCollections.map((c) => c.id)).toEqual([col3.id]);

      // Third save clears featured collections
      await homepageService.updateHomepageContent({
        heading: "Cleared",
        collectionIds: [],
      });

      admin = await homepageService.getHomepageContentAdmin();
      expect(admin.featuredCollections).toEqual([]);
    });

    it("enforces max 4 collections", async () => {
      const collections = await Promise.all([
        collectionService.createCollection({ name: "C1", slug: "c1" }),
        collectionService.createCollection({ name: "C2", slug: "c2" }),
        collectionService.createCollection({ name: "C3", slug: "c3" }),
        collectionService.createCollection({ name: "C4", slug: "c4" }),
        collectionService.createCollection({ name: "C5", slug: "c5" }),
      ]);

      await expect(
        homepageService.updateHomepageContent({
          heading: "Too Many",
          collectionIds: collections.map((c) => c.id),
        }),
      ).rejects.toThrow();
    });

    it("rejects duplicate collection IDs", async () => {
      const col = await collectionService.createCollection({
        name: "Col",
        slug: "col",
      });

      await expect(
        homepageService.updateHomepageContent({
          heading: "Duplicate",
          collectionIds: [col.id, col.id],
        }),
      ).rejects.toThrow();
    });

    it("rejects unknown collection IDs with BadRequestError", async () => {
      const fakeId = crypto.randomUUID();

      await expect(
        homepageService.updateHomepageContent({
          heading: "Unknown ID",
          collectionIds: [fakeId],
        }),
      ).rejects.toThrow(BadRequestError);
    });

    it("enforces database singleton constraint (id = 1)", async () => {
      // Trying to insert a second row with id = 2 should fail with check violation
      await expect(
        db.execute(sql`
          INSERT INTO homepage_content (id, hero_heading)
          VALUES (2, 'Invalid Second Row')
        `),
      ).rejects.toThrow();
    });

    it("rolls back transaction if an error occurs", async () => {
      // Initial state
      await homepageService.updateHomepageContent({
        heading: "Initial Stable Heading",
        collectionIds: [],
      });

      // Trigger failure during transaction with invalid collection
      const fakeId = crypto.randomUUID();
      await expect(
        homepageService.updateHomepageContent({
          heading: "Failed Update Heading",
          collectionIds: [fakeId],
        }),
      ).rejects.toThrow();

      // Heading must remain the initial one
      const admin = await homepageService.getHomepageContentAdmin();
      expect(admin.hero.heading).toBe("Initial Stable Heading");
    });

    it("cascades deletion when a collection is deleted", async () => {
      const col1 = await collectionService.createCollection({
        name: "Keep",
        slug: "keep",
      });
      const col2 = await collectionService.createCollection({
        name: "Delete Me",
        slug: "delete-me",
      });

      await homepageService.updateHomepageContent({
        heading: "Cascade Test",
        collectionIds: [col1.id, col2.id],
      });

      let admin = await homepageService.getHomepageContentAdmin();
      expect(admin.featuredCollections).toHaveLength(2);

      // Delete collection 2
      await collectionService.deleteCollection(col2.id);

      admin = await homepageService.getHomepageContentAdmin();
      expect(admin.featuredCollections).toHaveLength(1);
      expect(admin.featuredCollections[0].id).toBe(col1.id);
    });
  });

  describe("hero image", () => {
    const firstHeroImage = {
      publicId: "commerce-core/homepage/hero-banner",
      url: `https://res.cloudinary.com/${cloudName}/image/upload/v1/hero-banner.jpg`,
    };
    const secondHeroImage = {
      publicId: "commerce-core/homepage/hero-banner-2",
      url: `https://res.cloudinary.com/${cloudName}/image/upload/v1/hero-banner-2.jpg`,
    };

    it("sets a hero image for admin and storefront reads", async () => {
      await homepageService.updateHomepageContent({
        heading: "Hero",
        heroImage: firstHeroImage,
      });

      const admin = await homepageService.getHomepageContentAdmin();
      expect(admin.hero.heroImage).toEqual(firstHeroImage);
      expect(admin.heroImage).toEqual(firstHeroImage);

      const storefront = await homepageService.getHomepageForStorefront();
      expect(storefront.hero.heroImage).toEqual(firstHeroImage);
      expect(destroy).not.toHaveBeenCalled();
    });

    it("keeps the existing image when heroImage is omitted", async () => {
      await homepageService.updateHomepageContent({
        heading: "First",
        heroImage: firstHeroImage,
      });

      await homepageService.updateHomepageContent({ heading: "Second" });

      const admin = await homepageService.getHomepageContentAdmin();
      expect(admin.hero.heroImage).toEqual(firstHeroImage);
      expect(destroy).not.toHaveBeenCalled();
    });

    it("removes the image and deletes the old asset", async () => {
      await homepageService.updateHomepageContent({
        heading: "With image",
        heroImage: firstHeroImage,
      });

      await homepageService.updateHomepageContent({
        heading: "Without image",
        heroImage: null,
      });

      const admin = await homepageService.getHomepageContentAdmin();
      expect(admin.hero.heroImage).toBeNull();
      expect(destroy).toHaveBeenCalledWith(firstHeroImage.publicId, {
        resource_type: "image",
      });
    });

    it("replaces the image and deletes only the previous asset", async () => {
      await homepageService.updateHomepageContent({
        heading: "With first image",
        heroImage: firstHeroImage,
      });

      await homepageService.updateHomepageContent({
        heading: "With second image",
        heroImage: secondHeroImage,
      });

      const admin = await homepageService.getHomepageContentAdmin();
      expect(admin.hero.heroImage).toEqual(secondHeroImage);
      expect(destroy).toHaveBeenCalledTimes(1);
      expect(destroy).toHaveBeenCalledWith(firstHeroImage.publicId, {
        resource_type: "image",
      });
    });
  });

  describe("getHomepageForStorefront", () => {
    it("returns default hero and empty featured list when no row exists", async () => {
      const data = await homepageService.getHomepageForStorefront();

      expect(data.hero.heading).toBe(siteConfig.name);
      expect(data.hero.subheading).toBe(siteConfig.description);
      expect(data.hero.ctaLabel).toBeNull();
      expect(data.hero.ctaHref).toBeNull();
      expect(data.featuredCollections).toEqual([]);
    });

    it("returns custom hero and published featured collections with products in sort order", async () => {
      const col1 = await collectionService.createCollection({
        name: "Featured One",
        slug: "featured-one",
        isPublished: true,
      });
      const col2 = await collectionService.createCollection({
        name: "Featured Two",
        slug: "featured-two",
        isPublished: true,
      });

      const p1 = await makeProduct("Product 1", "p1", true);
      const p2 = await makeProduct("Product 2", "p2", true);

      await collectionService.setCollectionProducts(col1.id, [p1.id]);
      await collectionService.setCollectionProducts(col2.id, [p2.id]);

      await homepageService.updateHomepageContent({
        heading: "Welcome to Our Store",
        subheading: "Browse our exclusive gear.",
        ctaLabel: "Shop All",
        ctaHref: "/products",
        collectionIds: [col2.id, col1.id], // Defined order: col2 first, then col1
      });

      const data = await homepageService.getHomepageForStorefront();

      expect(data.hero.heading).toBe("Welcome to Our Store");
      expect(data.hero.subheading).toBe("Browse our exclusive gear.");
      expect(data.hero.ctaLabel).toBe("Shop All");
      expect(data.hero.ctaHref).toBe("/products");

      expect(data.featuredCollections).toHaveLength(2);
      expect(data.featuredCollections[0].id).toBe(col2.id);
      expect(data.featuredCollections[0].name).toBe("Featured Two");
      expect(data.featuredCollections[0].products).toHaveLength(1);
      expect(data.featuredCollections[0].products[0].id).toBe(p2.id);

      expect(data.featuredCollections[1].id).toBe(col1.id);
      expect(data.featuredCollections[1].name).toBe("Featured One");
      expect(data.featuredCollections[1].products).toHaveLength(1);
      expect(data.featuredCollections[1].products[0].id).toBe(p1.id);
    });

    it("silently skips unpublished collections", async () => {
      const publishedCol = await collectionService.createCollection({
        name: "Published Collection",
        slug: "published-col",
        isPublished: true,
      });
      const unpublishedCol = await collectionService.createCollection({
        name: "Draft Collection",
        slug: "draft-col",
        isPublished: false,
      });

      const product = await makeProduct("Active Product", "active-p", true);
      await collectionService.setCollectionProducts(publishedCol.id, [
        product.id,
      ]);
      await collectionService.setCollectionProducts(unpublishedCol.id, [
        product.id,
      ]);

      await homepageService.updateHomepageContent({
        heading: "Draft Filter Test",
        collectionIds: [unpublishedCol.id, publishedCol.id],
      });

      const data = await homepageService.getHomepageForStorefront();

      // Only the published collection should appear
      expect(data.featuredCollections).toHaveLength(1);
      expect(data.featuredCollections[0].id).toBe(publishedCol.id);
    });

    it("silently skips published collections with zero purchasable products", async () => {
      const emptyCol = await collectionService.createCollection({
        name: "Empty Collection",
        slug: "empty-col",
        isPublished: true,
      });

      const draftProductCol = await collectionService.createCollection({
        name: "Draft Product Collection",
        slug: "draft-prod-col",
        isPublished: true,
      });
      const draftProduct = await makeProduct("Draft Product", "draft-p", false);
      await collectionService.setCollectionProducts(draftProductCol.id, [
        draftProduct.id,
      ]);

      const populatedCol = await collectionService.createCollection({
        name: "Populated Collection",
        slug: "pop-col",
        isPublished: true,
      });
      const activeProduct = await makeProduct("Active Prod", "active-p2", true);
      await collectionService.setCollectionProducts(populatedCol.id, [
        activeProduct.id,
      ]);

      await homepageService.updateHomepageContent({
        heading: "Empty Filter Test",
        collectionIds: [emptyCol.id, draftProductCol.id, populatedCol.id],
      });

      const data = await homepageService.getHomepageForStorefront();

      // Both the empty collection and the collection with only draft products must be skipped
      expect(data.featuredCollections).toHaveLength(1);
      expect(data.featuredCollections[0].id).toBe(populatedCol.id);
    });
  });
});
