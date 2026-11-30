import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { cache } from "react";

import {
  BadRequestError,
  ConflictError,
  NotFoundError,
} from "@/lib/api/errors";
import { db } from "@/lib/db/client";
import { isUniqueViolation } from "@/lib/db/errors";
import {
  collectionProducts,
  collections,
  productImages,
  products,
} from "@/lib/db/schema";
import { purchasableCondition } from "../queries";
import {
  createCollectionSchema,
  updateCollectionSchema,
  type CreateCollectionInput,
  type UpdateCollectionInput,
} from "../collection-validation";

export type CollectionProductAdmin = {
  id: string;
  name: string;
  slug: string;
  status: "draft" | "published";
  isDisabled: boolean;
  sortOrder: number;
};

export type CollectionAdminDetail = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  isPublished: boolean;
  createdAt: Date;
  updatedAt: Date;
  products: CollectionProductAdmin[];
};

export type CollectionAdminRow = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  is_published: boolean;
  created_at: Date;
  updated_at: Date;
  productCount: number;
};

export type CollectionPreviewImage = {
  url: string;
  altText: string | null;
};

export type PublishedCollectionWithPreview = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  productCount: number;
  previewImages: CollectionPreviewImage[];
};

export async function assertCollectionExists(id: string): Promise<void> {
  const [row] = await db
    .select({ id: collections.id })
    .from(collections)
    .where(eq(collections.id, id))
    .limit(1);

  if (!row) {
    throw new NotFoundError("Collection not found.");
  }
}

/* Admin Operations */

export async function listCollectionsAdmin(): Promise<CollectionAdminRow[]> {
  return await db
    .select({
      id: collections.id,
      name: collections.name,
      slug: collections.slug,
      description: collections.description,
      is_published: collections.is_published,
      created_at: collections.created_at,
      updated_at: collections.updated_at,
      productCount: sql<number>`count(${products.id})::int`,
    })
    .from(collections)
    .leftJoin(
      collectionProducts,
      eq(collections.id, collectionProducts.collection_id),
    )
    .leftJoin(
      products,
      and(
        eq(collectionProducts.product_id, products.id),
        isNull(products.deleted_at),
      ),
    )
    .groupBy(collections.id)
    .orderBy(asc(collections.name));
}

export async function getCollectionAdmin(id: string): Promise<CollectionAdminDetail> {
  const collection = await db.query.collections.findFirst({
    where: eq(collections.id, id),
    with: {
      products: {
        orderBy: asc(collectionProducts.sort_order),
        with: {
          product: true,
        },
      },
    },
  });

  if (!collection) {
    throw new NotFoundError("Collection not found.");
  }

  return {
    id: collection.id,
    name: collection.name,
    slug: collection.slug,
    description: collection.description,
    isPublished: collection.is_published,
    createdAt: collection.created_at,
    updatedAt: collection.updated_at,
    products: collection.products
      .filter((cp) => cp.product.deleted_at === null)
      .map((cp) => ({
        id: cp.product.id,
        name: cp.product.name,
        slug: cp.product.slug,
        status: cp.product.status,
        isDisabled: cp.product.is_disabled,
        sortOrder: cp.sort_order,
      })),
  };
}

export async function createCollection(input: CreateCollectionInput) {
  const data = createCollectionSchema.parse(input);

  try {
    const [row] = await db
      .insert(collections)
      .values({
        name: data.name,
        slug: data.slug,
        description: data.description ?? null,
        is_published: data.isPublished ?? false,
      })
      .returning();
    return row;
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new ConflictError(
        `A collection with slug "${data.slug}" already exists.`,
      );
    }
    throw error;
  }
}

export async function updateCollection(id: string, input: UpdateCollectionInput) {
  const data = updateCollectionSchema.parse(input);
  await assertCollectionExists(id);

  try {
    const [row] = await db
      .update(collections)
      .set({
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.slug !== undefined ? { slug: data.slug } : {}),
        ...(data.description !== undefined ? { description: data.description } : {}),
        ...(data.isPublished !== undefined ? { is_published: data.isPublished } : {}),
        updated_at: new Date(),
      })
      .where(eq(collections.id, id))
      .returning();

    return row;
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new ConflictError("Another collection already uses that slug.");
    }
    throw error;
  }
}

export async function deleteCollection(id: string): Promise<void> {
  await assertCollectionExists(id);
  // Due to ON DELETE CASCADE on collection_products.collection_id,
  // membership rows are automatically cleaned up, and products are untouched (DEC-044).
  await db.delete(collections).where(eq(collections.id, id));
}

export async function setCollectionProducts(
  collectionId: string,
  productIds: string[],
): Promise<{ collectionId: string; productIds: string[] }> {
  await assertCollectionExists(collectionId);

  if (new Set(productIds).size !== productIds.length) {
    throw new BadRequestError("Product IDs must not contain duplicates.");
  }

  if (productIds.length > 200) {
    throw new BadRequestError("A collection cannot contain more than 200 products.");
  }

  return await db.transaction(async (tx) => {
    if (productIds.length > 0) {
      const existing = await tx
        .select({ id: products.id })
        .from(products)
        .where(
          and(
            inArray(products.id, productIds),
            isNull(products.deleted_at),
          ),
        );

      if (existing.length !== productIds.length) {
        throw new BadRequestError("One or more products do not exist.");
      }
    }

    await tx
      .delete(collectionProducts)
      .where(eq(collectionProducts.collection_id, collectionId));

    if (productIds.length > 0) {
      await tx.insert(collectionProducts).values(
        productIds.map((productId, sortOrder) => ({
          collection_id: collectionId,
          product_id: productId,
          sort_order: sortOrder,
        })),
      );
    }

    await tx
      .update(collections)
      .set({ updated_at: new Date() })
      .where(eq(collections.id, collectionId));

    return { collectionId, productIds };
  });
}

/* Storefront Reads */

export const listPublishedCollections = cache(async () => {
  return db
    .select()
    .from(collections)
    .where(eq(collections.is_published, true))
    .orderBy(asc(collections.name));
});

const MAX_PREVIEW_IMAGES = 4;

/**
 * Collections index read: every published collection with its storefront-
 * visible product count and up to four preview images.
 *
 * Two queries total. Visibility is exactly `purchasableCondition()` — the same
 * rule `listStorefrontProducts({ collectionSlug })` applies — so drafts,
 * disabled, and soft-deleted products are neither counted nor previewed.
 * Products are seeded in the collection's own order (`sort_order`, then the
 * featured ordering's `created_at DESC, id DESC` tiebreak) and the primary
 * image per product is the first by `sort_order`/`id`, matching ProductCard.
 */
export async function listPublishedCollectionsWithPreview(): Promise<
  PublishedCollectionWithPreview[]
> {
  const published = await db
    .select({
      id: collections.id,
      slug: collections.slug,
      name: collections.name,
      description: collections.description,
    })
    .from(collections)
    .where(eq(collections.is_published, true))
    .orderBy(asc(collections.name));

  if (published.length === 0) {
    return [];
  }

  const primaryImage = db
    .select({
      url: productImages.url,
      altText: productImages.alt_text,
    })
    .from(productImages)
    .where(eq(productImages.product_id, products.id))
    .orderBy(asc(productImages.sort_order), asc(productImages.id))
    .limit(1)
    .as("primary_image");

  const rows = await db
    .select({
      collectionId: collectionProducts.collection_id,
      imageUrl: primaryImage.url,
      imageAltText: primaryImage.altText,
    })
    .from(collectionProducts)
    .innerJoin(products, eq(products.id, collectionProducts.product_id))
    .leftJoinLateral(primaryImage, sql`true`)
    .where(
      and(
        inArray(
          collectionProducts.collection_id,
          published.map((collection) => collection.id),
        ),
        purchasableCondition(),
      ),
    )
    .orderBy(
      asc(collectionProducts.collection_id),
      asc(collectionProducts.sort_order),
      desc(products.created_at),
      desc(products.id),
    );

  const productCounts = new Map<string, number>();
  const previewImages = new Map<string, CollectionPreviewImage[]>();

  for (const row of rows) {
    productCounts.set(row.collectionId, (productCounts.get(row.collectionId) ?? 0) + 1);

    if (row.imageUrl === null) {
      continue;
    }

    const preview = previewImages.get(row.collectionId) ?? [];
    if (preview.length < MAX_PREVIEW_IMAGES) {
      preview.push({ url: row.imageUrl, altText: row.imageAltText });
      previewImages.set(row.collectionId, preview);
    }
  }

  return published.map((collection) => ({
    ...collection,
    productCount: productCounts.get(collection.id) ?? 0,
    previewImages: previewImages.get(collection.id) ?? [],
  }));
}

export async function getPublishedCollectionBySlug(slug: string) {
  const [row] = await db
    .select()
    .from(collections)
    .where(and(eq(collections.slug, slug), eq(collections.is_published, true)))
    .limit(1);

  if (!row) {
    throw new NotFoundError("Collection not found.");
  }
  return row;
}
