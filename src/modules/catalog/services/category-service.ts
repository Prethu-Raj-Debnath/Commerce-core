import { asc, eq } from "drizzle-orm";
import { cache } from "react";

import { ConflictError, NotFoundError } from "@/lib/api/errors";
import { db } from "@/lib/db/client";
import {
  isForeignKeyViolation,
  isReferencedViolation,
  isUniqueViolation,
} from "@/lib/db/errors";
import { categories } from "@/lib/db/schema";
import type { CreateCategoryInput, UpdateCategoryInput } from "../validation";

export const listCategories = cache(async () => {
  return db.select().from(categories).orderBy(asc(categories.name));
});

export async function getCategory(id: string) {
  const [row] = await db
    .select()
    .from(categories)
    .where(eq(categories.id, id))
    .limit(1);

  if (!row) {
    throw new NotFoundError("Category not found.");
  }
  return row;
}

async function assertCategoryExists(id: string): Promise<void> {
  const [row] = await db
    .select({ id: categories.id })
    .from(categories)
    .where(eq(categories.id, id))
    .limit(1);

  if (!row) {
    throw new NotFoundError("Parent category not found.");
  }
}

/**
 * Cycle prevention is an app-level rule (the schema can't express it): a
 * category may not become its own ancestor.
 */
async function assertNoCycle(
  categoryId: string,
  proposedParentId: string,
): Promise<void> {
  const seen = new Set<string>();
  let cursor: string | null = proposedParentId;

  while (cursor) {
    if (cursor === categoryId) {
      throw new ConflictError("This change would create a category cycle.");
    }
    if (seen.has(cursor)) {
      return;
    }
    seen.add(cursor);

    const [parent] = await db
      .select({ parentId: categories.parent_id })
      .from(categories)
      .where(eq(categories.id, cursor))
      .limit(1);

    cursor = parent?.parentId ?? null;
  }
}

export async function createCategory(input: CreateCategoryInput) {
  if (input.parentId) {
    await assertCategoryExists(input.parentId);
  }

  try {
    const [row] = await db
      .insert(categories)
      .values({
        name: input.name,
        slug: input.slug,
        parent_id: input.parentId ?? null,
      })
      .returning();
    return row;
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new ConflictError(
        `A category with slug "${input.slug}" already exists.`,
      );
    }
    if (isForeignKeyViolation(error)) {
      throw new NotFoundError("Parent category not found.");
    }
    throw error;
  }
}

export async function updateCategory(id: string, input: UpdateCategoryInput) {
  await getCategory(id);

  if (input.parentId !== undefined && input.parentId !== null) {
    if (input.parentId === id) {
      throw new ConflictError("A category cannot be its own parent.");
    }
    await assertCategoryExists(input.parentId);
    await assertNoCycle(id, input.parentId);
  }

  try {
    const [row] = await db
      .update(categories)
      .set({
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.slug !== undefined ? { slug: input.slug } : {}),
        ...(input.parentId !== undefined ? { parent_id: input.parentId } : {}),
        updated_at: new Date(),
      })
      .where(eq(categories.id, id))
      .returning();

    return row;
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new ConflictError("Another category already uses that slug.");
    }
    if (isForeignKeyViolation(error)) {
      throw new NotFoundError("Parent category not found.");
    }
    throw error;
  }
}

/**
 * `product_categories.category_id` is RESTRICT (DEC-018): a category still
 * assigned to any product cannot be deleted, so a published product can never
 * be silently dropped below its ">=1 category" invariant. Children are
 * promoted to top-level via `parent_id ON DELETE SET NULL`.
 */
export async function deleteCategory(id: string): Promise<void> {
  await getCategory(id);

  try {
    await db.delete(categories).where(eq(categories.id, id));
  } catch (error) {
    if (isReferencedViolation(error)) {
      throw new ConflictError(
        "Category is assigned to one or more products. Reassign them before deleting it.",
      );
    }
    throw error;
  }
}
