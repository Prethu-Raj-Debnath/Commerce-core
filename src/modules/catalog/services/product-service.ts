import { and, asc, desc, eq, ilike, inArray, isNull } from "drizzle-orm";

import {
  BadRequestError,
  ConflictError,
  InvariantError,
  NotFoundError,
} from "@/lib/api/errors";
import { db } from "@/lib/db/client";
import { isForeignKeyViolation, isUniqueViolation } from "@/lib/db/errors";
import {
  categories,
  productCategories,
  productImages,
  products,
  variants,
} from "@/lib/db/schema";
import type { CreateProductInput, UpdateProductInput } from "../validation";
import { lockProduct } from "./shared";

async function getProductRowOrThrow(productId: string) {
  const [row] = await db
    .select()
    .from(products)
    .where(and(eq(products.id, productId), isNull(products.deleted_at)))
    .limit(1);

  if (!row) {
    throw new NotFoundError("Product not found.");
  }
  return row;
}

async function assertCategoryIdsExist(categoryIds: string[]): Promise<void> {
  if (categoryIds.length === 0) {
    return;
  }

  const rows = await db
    .select({ id: categories.id })
    .from(categories)
    .where(inArray(categories.id, categoryIds));

  if (rows.length !== new Set(categoryIds).size) {
    throw new BadRequestError("One or more categories do not exist.");
  }
}

export async function listProducts(
  status?: "draft" | "published",
  q?: string,
) {
  const conditions = [isNull(products.deleted_at)];
  if (status) {
    conditions.push(eq(products.status, status));
  }
  if (q && q.trim() !== "") {
    conditions.push(ilike(products.name, `%${q.trim()}%`));
  }

  return db.query.products.findMany({
    where: and(...conditions),
    orderBy: desc(products.created_at),
    with: {
      categories: { with: { category: true } },
      images: { orderBy: asc(productImages.sort_order) },
      variants: true,
    },
  });
}

export async function getProduct(productId: string) {
  const product = await db.query.products.findFirst({
    where: and(eq(products.id, productId), isNull(products.deleted_at)),
    with: {
      categories: { with: { category: true } },
      images: { orderBy: asc(productImages.sort_order) },
      options: { with: { values: true } },
      variants: {
        with: { optionValues: true, inventory: true },
      },
    },
  });

  if (!product) {
    throw new NotFoundError("Product not found.");
  }
  return product;
}

export async function createProduct(input: CreateProductInput) {
  const categoryIds = input.categoryIds ?? [];
  await assertCategoryIdsExist(categoryIds);

  try {
    return await db.transaction(async (tx) => {
      const [product] = await tx
        .insert(products)
        .values({
          name: input.name,
          slug: input.slug,
          description: input.description ?? null,
        })
        .returning();

      if (categoryIds.length > 0) {
        await tx.insert(productCategories).values(
          categoryIds.map((categoryId) => ({
            product_id: product.id,
            category_id: categoryId,
          })),
        );
      }

      // DEC-016: an option-less product's price/SKU live on a default variant
      // that the creation flow creates for it. Stock is set later through the
      // inventory endpoint (Inventory owns stock; Catalog doesn't).
      if (input.defaultVariant) {
        await tx.insert(variants).values({
          product_id: product.id,
          sku: input.defaultVariant.sku,
          price: input.defaultVariant.price,
        });
      }

      return product;
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new ConflictError(
        "A product or variant with that slug/SKU already exists.",
      );
    }
    if (isForeignKeyViolation(error)) {
      throw new BadRequestError("One or more categories do not exist.");
    }
    throw error;
  }
}

export async function updateProduct(
  productId: string,
  input: UpdateProductInput,
) {
  await getProductRowOrThrow(productId);

  try {
    const [row] = await db
      .update(products)
      .set({
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.slug !== undefined ? { slug: input.slug } : {}),
        ...(input.description !== undefined
          ? { description: input.description }
          : {}),
        ...(input.isDisabled !== undefined
          ? { is_disabled: input.isDisabled }
          : {}),
        updated_at: new Date(),
      })
      .where(eq(products.id, productId))
      .returning();

    return row;
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new ConflictError("Another product already uses that slug.");
    }
    throw error;
  }
}

/**
 * Soft delete (DEC-015/018). Hard delete would be blocked by the RESTRICT
 * FK from variants anyway, and order history (Phase C) must survive.
 */
export async function deleteProduct(productId: string): Promise<void> {
  await getProductRowOrThrow(productId);

  await db
    .update(products)
    .set({ deleted_at: new Date(), updated_at: new Date() })
    .where(eq(products.id, productId));
}

/**
 * DEC-019: publishing requires at least one category and one variant. This is
 * the single load-bearing check that keeps an incomplete draft from becoming
 * customer-visible.
 *
 * The product row is locked first so the count-then-publish sequence is atomic
 * against concurrent variant/category removal for the same product.
 */
export async function publishProduct(productId: string) {
  return db.transaction(async (tx) => {
    await lockProduct(tx, productId);

    const categoryCount = await tx
      .select({ id: productCategories.category_id })
      .from(productCategories)
      .where(eq(productCategories.product_id, productId));

    const variantCount = await tx
      .select({ id: variants.id })
      .from(variants)
      .where(eq(variants.product_id, productId));

    const problems: string[] = [];
    if (categoryCount.length === 0) {
      problems.push("product has no category");
    }
    if (variantCount.length === 0) {
      problems.push("product has no variant");
    }

    if (problems.length > 0) {
      throw new InvariantError(`Cannot publish: ${problems.join(" and ")}.`);
    }

    const [row] = await tx
      .update(products)
      .set({ status: "published", updated_at: new Date() })
      .where(eq(products.id, productId))
      .returning();

    return row;
  });
}

export async function unpublishProduct(productId: string) {
  await getProductRowOrThrow(productId);

  const [row] = await db
    .update(products)
    .set({ status: "draft", updated_at: new Date() })
    .where(eq(products.id, productId))
    .returning();

  return row;
}

export async function linkCategory(
  productId: string,
  categoryId: string,
): Promise<void> {
  await getProductRowOrThrow(productId);
  await assertCategoryIdsExist([categoryId]);

  await db
    .insert(productCategories)
    .values({ product_id: productId, category_id: categoryId })
    .onConflictDoNothing();
}

/**
 * DEC-019a: unlinking the last category of a published product is rejected in
 * the service layer (the schema can't express a minimum).
 */
export async function unlinkCategory(
  productId: string,
  categoryId: string,
): Promise<void> {
  await db.transaction(async (tx) => {
    const product = await lockProduct(tx, productId);

    if (product.status === "published") {
      const rows = await tx
        .select({ categoryId: productCategories.category_id })
        .from(productCategories)
        .where(eq(productCategories.product_id, productId));

      if (
        rows.length <= 1 &&
        rows.some((row) => row.categoryId === categoryId)
      ) {
        throw new InvariantError(
          "Cannot remove the only category of a published product.",
        );
      }
    }

    await tx
      .delete(productCategories)
      .where(
        and(
          eq(productCategories.product_id, productId),
          eq(productCategories.category_id, categoryId),
        ),
      );
  });
}
