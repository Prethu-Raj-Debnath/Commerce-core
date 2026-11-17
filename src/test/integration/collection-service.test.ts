import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";

import { BadRequestError, ConflictError, NotFoundError } from "@/lib/api/errors";
import { collectionProducts, productImages, products } from "@/lib/db/schema";
import { testDb } from "@/lib/db/test-client";
import * as categoryService from "@/modules/catalog/services/category-service";
import * as collectionService from "@/modules/catalog/services/collection-service";
import * as productService from "@/modules/catalog/services/product-service";
import { resetDatabase } from "@/test/db";

beforeEach(resetDatabase);

async function makeProduct(slug: string, status: "draft" | "published" = "published", categoryId?: string) {
  const catId = categoryId ?? (await categoryService.createCategory({ name: `Cat ${slug}`, slug: `cat-${slug}` })).id;
  const product = await productService.createProduct({
    name: `Product ${slug}`,
    slug,
    categoryIds: [catId],
    defaultVariant: { sku: `${slug}-sku`, price: 1000 },
  });
  if (status === "published") {
    await productService.publishProduct(product.id);
  }
  return product;
}

async function insertImage(
  productId: string,
  sortOrder = 0,
  altText: string | null = null,
) {
  const [row] = await testDb
    .insert(productImages)
    .values({
      product_id: productId,
      cloudinary_public_id: `test/${productId}/${sortOrder}`,
      url: `https://example.test/${productId}-${sortOrder}.jpg`,
      alt_text: altText,
      sort_order: sortOrder,
    })
    .returning();
  return row;
}

describe("collection service", () => {
  describe("create, update, and getCollectionAdmin", () => {
    it("creates, updates, and reads collections", async () => {
      const created = await collectionService.createCollection({
        name: "Winter Warmers",
        slug: "winter-warmers",
        description: "Cozy clothes",
        isPublished: true,
      });

      expect(created.name).toBe("Winter Warmers");
      expect(created.slug).toBe("winter-warmers");
      expect(created.is_published).toBe(true);

      const updated = await collectionService.updateCollection(created.id, {
        name: "Winter Warmers 2026",
        isPublished: false,
      });

      expect(updated.name).toBe("Winter Warmers 2026");
      expect(updated.is_published).toBe(false);

      const adminDetail = await collectionService.getCollectionAdmin(created.id);
      expect(adminDetail.name).toBe("Winter Warmers 2026");
      expect(adminDetail.isPublished).toBe(false);
      expect(adminDetail.products).toEqual([]);
    });

    it("lists collections with accurate productCount and excludes soft-deleted products", async () => {
      const col = await collectionService.createCollection({
        name: "Capsule",
        slug: "capsule",
      });
      const p1 = await makeProduct("capsule-1");
      const p2 = await makeProduct("capsule-2");

      await collectionService.setCollectionProducts(col.id, [p1.id, p2.id]);

      const listBefore = await collectionService.listCollectionsAdmin();
      const colEntryBefore = listBefore.find((c) => c.id === col.id);
      expect(colEntryBefore?.productCount).toBe(2);

      const adminBefore = await collectionService.getCollectionAdmin(col.id);
      expect(adminBefore.products).toHaveLength(2);

      // Soft delete p1
      await testDb
        .update(products)
        .set({ deleted_at: new Date() })
        .where(eq(products.id, p1.id));

      const listAfter = await collectionService.listCollectionsAdmin();
      const colEntryAfter = listAfter.find((c) => c.id === col.id);
      expect(colEntryAfter?.productCount).toBe(1);

      const adminAfter = await collectionService.getCollectionAdmin(col.id);
      expect(adminAfter.products).toHaveLength(1);
      expect(adminAfter.products[0].id).toBe(p2.id);
    });

    it("rejects duplicate slugs on create and update", async () => {
      await collectionService.createCollection({
        name: "Spring",
        slug: "spring",
      });

      await expect(
        collectionService.createCollection({
          name: "Spring Duplicate",
          slug: "spring",
        }),
      ).rejects.toBeInstanceOf(ConflictError);

      const summer = await collectionService.createCollection({
        name: "Summer",
        slug: "summer",
      });

      await expect(
        collectionService.updateCollection(summer.id, { slug: "spring" }),
      ).rejects.toBeInstanceOf(ConflictError);
    });

    it("throws NotFoundError when reading or updating unknown collection", async () => {
      const unknownId = "00000000-0000-4000-8000-000000000000";
      await expect(
        collectionService.getCollectionAdmin(unknownId),
      ).rejects.toBeInstanceOf(NotFoundError);

      await expect(
        collectionService.updateCollection(unknownId, { name: "test" }),
      ).rejects.toBeInstanceOf(NotFoundError);

      await expect(
        collectionService.deleteCollection(unknownId),
      ).rejects.toBeInstanceOf(NotFoundError);
    });
  });

  describe("setCollectionProducts", () => {
    it("assigns sort_order from array index and replaces existing membership atomically", async () => {
      const col = await collectionService.createCollection({
        name: "Featured Items",
        slug: "featured-items",
      });

      const p1 = await makeProduct("item-1");
      const p2 = await makeProduct("item-2");
      const p3 = await makeProduct("item-3", "draft"); // Draft product MAY be member

      // Set initial products [p1, p2]
      await collectionService.setCollectionProducts(col.id, [p1.id, p2.id]);

      let detail = await collectionService.getCollectionAdmin(col.id);
      expect(detail.products.map((p) => ({ id: p.id, sortOrder: p.sortOrder }))).toEqual([
        { id: p1.id, sortOrder: 0 },
        { id: p2.id, sortOrder: 1 },
      ]);

      // Replace with [p3, p1] -> p2 removed, p3 first (0), p1 second (1)
      await collectionService.setCollectionProducts(col.id, [p3.id, p1.id]);

      detail = await collectionService.getCollectionAdmin(col.id);
      expect(detail.products.map((p) => ({ id: p.id, sortOrder: p.sortOrder }))).toEqual([
        { id: p3.id, sortOrder: 0 },
        { id: p1.id, sortOrder: 1 },
      ]);
      expect(detail.products[0].status).toBe("draft");
    });

    it("clears all products when empty array is passed", async () => {
      const col = await collectionService.createCollection({
        name: "Clearable",
        slug: "clearable",
      });
      const p1 = await makeProduct("clear-1");
      await collectionService.setCollectionProducts(col.id, [p1.id]);

      await collectionService.setCollectionProducts(col.id, []);
      const detail = await collectionService.getCollectionAdmin(col.id);
      expect(detail.products).toEqual([]);
    });

    it("rejects duplicate product IDs in service call", async () => {
      const col = await collectionService.createCollection({
        name: "Dup Test",
        slug: "dup-test",
      });
      const p1 = await makeProduct("dup-1");

      await expect(
        collectionService.setCollectionProducts(col.id, [p1.id, p1.id]),
      ).rejects.toBeInstanceOf(BadRequestError);
    });

    it("rejects unknown product IDs and rolls back the entire transaction", async () => {
      const col = await collectionService.createCollection({
        name: "Rollback Test",
        slug: "rollback-test",
      });
      const p1 = await makeProduct("rb-1");
      await collectionService.setCollectionProducts(col.id, [p1.id]);

      const fakeId = "00000000-0000-4000-8000-999999999999";
      const p2 = await makeProduct("rb-2");

      await expect(
        collectionService.setCollectionProducts(col.id, [p2.id, fakeId]),
      ).rejects.toBeInstanceOf(BadRequestError);

      // Verify original [p1] is intact — transaction rolled back!
      const detail = await collectionService.getCollectionAdmin(col.id);
      expect(detail.products.map((p) => p.id)).toEqual([p1.id]);
    });
  });

  describe("deleteCollection", () => {
    it("removes collection_products join rows but never deletes products", async () => {
      const col = await collectionService.createCollection({
        name: "To Delete",
        slug: "to-delete",
      });
      const p1 = await makeProduct("survivor-1");
      await collectionService.setCollectionProducts(col.id, [p1.id]);

      await collectionService.deleteCollection(col.id);

      // Collection is gone
      await expect(
        collectionService.getCollectionAdmin(col.id),
      ).rejects.toBeInstanceOf(NotFoundError);

      // Join rows are gone
      const joinRows = await testDb.select().from(collectionProducts);
      expect(joinRows).toHaveLength(0);

      // Product still exists and was not deleted!
      const [productRow] = await testDb
        .select()
        .from(products)
        .where(eq(products.id, p1.id));
      expect(productRow).toBeDefined();
      expect(productRow.name).toBe("Product survivor-1");
    });
  });

  describe("storefront collection reads", () => {
    it("lists only published collections and retrieves by slug", async () => {
      await collectionService.createCollection({
        name: "Public Col",
        slug: "public-col",
        isPublished: true,
      });
      await collectionService.createCollection({
        name: "Draft Col",
        slug: "draft-col",
        isPublished: false,
      });

      const published = await collectionService.listPublishedCollections();
      expect(published.map((c) => c.slug)).toEqual(["public-col"]);

      const single = await collectionService.getPublishedCollectionBySlug("public-col");
      expect(single.slug).toBe("public-col");

      await expect(
        collectionService.getPublishedCollectionBySlug("draft-col"),
      ).rejects.toBeInstanceOf(NotFoundError);

      await expect(
        collectionService.getPublishedCollectionBySlug("non-existent"),
      ).rejects.toBeInstanceOf(NotFoundError);
    });
  });

  describe("listPublishedCollectionsWithPreview", () => {
    it("counts visible products and returns up to four primary preview images in curated order", async () => {
      const col = await collectionService.createCollection({
        name: "Preview Set",
        slug: "preview-set",
        description: "Four covers",
        isPublished: true,
      });

      const members: { id: string }[] = [];
      for (let index = 1; index <= 5; index += 1) {
        members.push(await makeProduct(`preview-${index}`));
      }
      await collectionService.setCollectionProducts(
        col.id,
        members.map((product) => product.id),
      );

      // The first product has two images; the lower sort_order must win.
      await insertImage(members[0].id, 1, "second");
      const primary = await insertImage(members[0].id, 0, "first");
      const second = await insertImage(members[1].id, 0);
      const third = await insertImage(members[2].id, 0);
      const fourth = await insertImage(members[3].id, 0);
      await insertImage(members[4].id, 0); // fifth falls outside the cap

      const entry = (
        await collectionService.listPublishedCollectionsWithPreview()
      ).find((collection) => collection.id === col.id);

      expect(entry?.name).toBe("Preview Set");
      expect(entry?.description).toBe("Four covers");
      expect(entry?.productCount).toBe(5);
      expect(entry?.previewImages).toEqual([
        { url: primary.url, altText: "first" },
        { url: second.url, altText: null },
        { url: third.url, altText: null },
        { url: fourth.url, altText: null },
      ]);
    });

    it("excludes unpublished collections", async () => {
      await collectionService.createCollection({
        name: "Public Set",
        slug: "public-set",
        isPublished: true,
      });
      await collectionService.createCollection({
        name: "Draft Set",
        slug: "draft-set",
        isPublished: false,
      });

      const list = await collectionService.listPublishedCollectionsWithPreview();

      expect(list.map((collection) => collection.slug)).toEqual(["public-set"]);
    });

    it("returns zero products and no previews for an empty collection", async () => {
      const col = await collectionService.createCollection({
        name: "Empty Set",
        slug: "empty-set",
        isPublished: true,
      });

      const entry = (
        await collectionService.listPublishedCollectionsWithPreview()
      ).find((collection) => collection.id === col.id);

      expect(entry?.productCount).toBe(0);
      expect(entry?.previewImages).toEqual([]);
    });

    it("skips products without an image and ignores non-purchasable members", async () => {
      const col = await collectionService.createCollection({
        name: "Filtered Set",
        slug: "filtered-set",
        isPublished: true,
      });

      const withoutImage = await makeProduct("no-image");
      const withImage = await makeProduct("has-image");
      const draft = await makeProduct("draft-member", "draft");

      await collectionService.setCollectionProducts(col.id, [
        withoutImage.id,
        withImage.id,
        draft.id,
      ]);

      const image = await insertImage(withImage.id, 0, "kept");
      await insertImage(draft.id, 0, "draft-only");

      const entry = (
        await collectionService.listPublishedCollectionsWithPreview()
      ).find((collection) => collection.id === col.id);

      expect(entry?.productCount).toBe(2);
      expect(entry?.previewImages).toEqual([
        { url: image.url, altText: "kept" },
      ]);
    });
  });
});
