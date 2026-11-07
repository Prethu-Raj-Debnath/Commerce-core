import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";

import {
  BadRequestError,
  ConflictError,
  NotFoundError,
} from "@/lib/api/errors";
import { db } from "@/lib/db/client";
import { isUniqueViolation } from "@/lib/db/errors";
import { collectionProducts, collections, products } from "@/lib/db/schema";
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

export async function listPublishedCollections() {
  return db
    .select()
    .from(collections)
    .where(eq(collections.is_published, true))
    .orderBy(asc(collections.name));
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
