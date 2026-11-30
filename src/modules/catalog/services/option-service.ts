import { and, asc, eq, getTableColumns, isNull } from "drizzle-orm";

import { ConflictError, NotFoundError } from "@/lib/api/errors";
import { db } from "@/lib/db/client";
import { isReferencedViolation, isUniqueViolation } from "@/lib/db/errors";
import {
  productOptionValues,
  productOptions,
  products,
} from "@/lib/db/schema";
import { assertProductExists } from "./shared";

export async function listOptions(productId: string) {
  await assertProductExists(productId);

  return db.query.productOptions.findMany({
    where: eq(productOptions.product_id, productId),
    orderBy: asc(productOptions.created_at),
    with: { values: { orderBy: asc(productOptionValues.created_at) } },
  });
}

async function getOptionOrThrow(optionId: string) {
  const [row] = await db
    .select(getTableColumns(productOptions))
    .from(productOptions)
    .innerJoin(
      products,
      and(
        eq(productOptions.product_id, products.id),
        isNull(products.deleted_at),
      ),
    )
    .where(eq(productOptions.id, optionId))
    .limit(1);

  if (!row) {
    throw new NotFoundError("Option not found.");
  }
  return row;
}

export async function createOption(productId: string, name: string) {
  await assertProductExists(productId);

  try {
    const [row] = await db
      .insert(productOptions)
      .values({ product_id: productId, name })
      .returning();
    return row;
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new ConflictError(`This product already has an option named "${name}".`);
    }
    throw error;
  }
}

export async function updateOption(optionId: string, name: string) {
  await getOptionOrThrow(optionId);

  try {
    const [row] = await db
      .update(productOptions)
      .set({ name, updated_at: new Date() })
      .where(eq(productOptions.id, optionId))
      .returning();
    return row;
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new ConflictError(`This product already has an option named "${name}".`);
    }
    throw error;
  }
}

/** CASCADE removes the option's values; RESTRICT blocks it while any value is
 * still referenced by a variant (DEC-018). */
export async function deleteOption(optionId: string): Promise<void> {
  await getOptionOrThrow(optionId);

  try {
    await db.delete(productOptions).where(eq(productOptions.id, optionId));
  } catch (error) {
    if (isReferencedViolation(error)) {
      throw new ConflictError(
        "This option's values are used by one or more variants. Remove those variants first.",
      );
    }
    throw error;
  }
}

async function getOptionValueOrThrow(valueId: string) {
  const [row] = await db
    .select(getTableColumns(productOptionValues))
    .from(productOptionValues)
    .innerJoin(
      productOptions,
      eq(productOptionValues.option_id, productOptions.id),
    )
    .innerJoin(
      products,
      and(
        eq(productOptions.product_id, products.id),
        isNull(products.deleted_at),
      ),
    )
    .where(eq(productOptionValues.id, valueId))
    .limit(1);

  if (!row) {
    throw new NotFoundError("Option value not found.");
  }
  return row;
}

export async function createOptionValue(optionId: string, value: string) {
  await getOptionOrThrow(optionId);

  try {
    const [row] = await db
      .insert(productOptionValues)
      .values({ option_id: optionId, value })
      .returning();
    return row;
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new ConflictError(`This option already has a value "${value}".`);
    }
    throw error;
  }
}

export async function updateOptionValue(valueId: string, value: string) {
  await getOptionValueOrThrow(valueId);

  try {
    const [row] = await db
      .update(productOptionValues)
      .set({ value, updated_at: new Date() })
      .where(eq(productOptionValues.id, valueId))
      .returning();
    return row;
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new ConflictError(`This option already has a value "${value}".`);
    }
    throw error;
  }
}

export async function deleteOptionValue(valueId: string): Promise<void> {
  await getOptionValueOrThrow(valueId);

  try {
    await db
      .delete(productOptionValues)
      .where(eq(productOptionValues.id, valueId));
  } catch (error) {
    if (isReferencedViolation(error)) {
      throw new ConflictError(
        "This option value is used by one or more variants. Remove those variants first.",
      );
    }
    throw error;
  }
}
