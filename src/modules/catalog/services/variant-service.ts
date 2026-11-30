import { asc, eq, inArray } from "drizzle-orm";

import { ConflictError, InvariantError, NotFoundError } from "@/lib/api/errors";
import { db } from "@/lib/db/client";
import { isUniqueViolation } from "@/lib/db/errors";
import {
  productOptionValues,
  productOptions,
  variantOptionValues,
  variants,
} from "@/lib/db/schema";
import type { DbExecutor } from "@/lib/db/types";
import type { CreateVariantInput, UpdateVariantInput } from "../validation";
import {
  assertImageBelongsToProduct,
  assertOptionValuesBelongToProduct,
  assertProductExists,
  assertUniqueOptionCombination,
  getVariantOrThrow,
  lockProduct,
} from "./shared";

export async function listVariants(productId: string) {
  await assertProductExists(productId);

  return db.query.variants.findMany({
    where: eq(variants.product_id, productId),
    orderBy: asc(variants.created_at),
    with: {
      optionValues: { with: { optionValue: { with: { option: true } } } },
      inventory: true,
      image: true,
    },
  });
}

export async function getVariant(id: string) {
  const variant = await db.query.variants.findFirst({
    where: eq(variants.id, id),
    with: {
      product: { columns: { deleted_at: true } },
      optionValues: { with: { optionValue: { with: { option: true } } } },
      inventory: true,
      image: true,
    },
  });

  if (!variant || variant.product.deleted_at !== null) {
    throw new NotFoundError("Variant not found.");
  }
  const { product: _product, ...rest } = variant;
  void _product;
  return rest;
}

export async function createVariant(
  productId: string,
  input: CreateVariantInput,
) {
  const optionValueIds = input.optionValueIds ?? [];

  try {
    return await db.transaction(async (tx) => {
      // Lock the product first so the option-combination uniqueness check and
      // the insert are one atomic unit per product: a competing create for the
      // same combination waits here, then sees the committed variant.
      await lockProduct(tx, productId);

      if (input.imageId) {
        await assertImageBelongsToProduct(productId, input.imageId, tx);
      }
      await assertOptionValuesBelongToProduct(productId, optionValueIds, tx);
      await assertUniqueOptionCombination(
        productId,
        optionValueIds,
        undefined,
        tx,
      );

      const [variant] = await tx
        .insert(variants)
        .values({
          product_id: productId,
          sku: input.sku,
          price: input.price,
          image_id: input.imageId ?? null,
        })
        .returning();

      if (optionValueIds.length > 0) {
        await tx.insert(variantOptionValues).values(
          optionValueIds.map((id) => ({
            variant_id: variant.id,
            option_value_id: id,
          })),
        );
      }

      return variant;
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new ConflictError(
        `A variant with SKU "${input.sku}" already exists.`,
      );
    }
    throw error;
  }
}

/**
 * Human-readable option label for one or more variants, e.g.
 * `"Size: M, Color: Blue"`. Options are ordered by the product's existing
 * option order (creation order, id tiebreak — the same order storefront reads
 * use). A variant with no options maps to `null`.
 *
 * This is the single implementation: cart display and the future order
 * snapshot must both call it rather than formatting labels themselves.
 */
export async function getVariantOptionLabels(
  variantIds: string[],
  executor: DbExecutor = db,
): Promise<Map<string, string | null>> {
  const labels = new Map<string, string | null>();
  for (const variantId of variantIds) {
    labels.set(variantId, null);
  }
  if (variantIds.length === 0) {
    return labels;
  }

  const rows = await executor
    .select({
      variantId: variantOptionValues.variant_id,
      optionName: productOptions.name,
      value: productOptionValues.value,
    })
    .from(variantOptionValues)
    .innerJoin(
      productOptionValues,
      eq(variantOptionValues.option_value_id, productOptionValues.id),
    )
    .innerJoin(
      productOptions,
      eq(productOptionValues.option_id, productOptions.id),
    )
    .where(inArray(variantOptionValues.variant_id, variantIds))
    .orderBy(asc(productOptions.created_at), asc(productOptions.id));

  const partsByVariant = new Map<string, string[]>();
  for (const row of rows) {
    const parts = partsByVariant.get(row.variantId) ?? [];
    parts.push(`${row.optionName}: ${row.value}`);
    partsByVariant.set(row.variantId, parts);
  }

  for (const [variantId, parts] of partsByVariant) {
    labels.set(variantId, parts.length > 0 ? parts.join(", ") : null);
  }

  return labels;
}

export async function updateVariant(id: string, input: UpdateVariantInput) {
  const variant = await getVariantOrThrow(id);

  try {
    return await db.transaction(async (tx) => {
      // Same per-product protocol: changing a variant's option values touches
      // the same uniqueness invariant as creation, so it takes the same lock.
      await lockProduct(tx, variant.product_id);

      if (input.imageId) {
        await assertImageBelongsToProduct(
          variant.product_id,
          input.imageId,
          tx,
        );
      }
      if (input.optionValueIds !== undefined) {
        await assertOptionValuesBelongToProduct(
          variant.product_id,
          input.optionValueIds,
          tx,
        );
        await assertUniqueOptionCombination(
          variant.product_id,
          input.optionValueIds,
          id,
          tx,
        );
      }

      const [updated] = await tx
        .update(variants)
        .set({
          ...(input.sku !== undefined ? { sku: input.sku } : {}),
          ...(input.price !== undefined ? { price: input.price } : {}),
          ...(input.imageId !== undefined ? { image_id: input.imageId } : {}),
          updated_at: new Date(),
        })
        .where(eq(variants.id, id))
        .returning();

      if (!updated) {
        throw new NotFoundError("Variant not found.");
      }

      if (input.optionValueIds !== undefined) {
        await tx
          .delete(variantOptionValues)
          .where(eq(variantOptionValues.variant_id, id));

        if (input.optionValueIds.length > 0) {
          await tx.insert(variantOptionValues).values(
            input.optionValueIds.map((optionValueId) => ({
              variant_id: id,
              option_value_id: optionValueId,
            })),
          );
        }
      }

      return updated;
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new ConflictError("Another variant already uses that SKU.");
    }
    throw error;
  }
}

/**
 * DEC-019a: deleting the last variant of a *published* product would leave a
 * purchasable product with no variant, so it is rejected. Drafts may drop to
 * zero variants freely.
 */
export async function deleteVariant(id: string): Promise<void> {
  await db.transaction(async (tx) => {
    const [variant] = await tx
      .select({ productId: variants.product_id })
      .from(variants)
      .where(eq(variants.id, id))
      .limit(1);

    if (!variant) {
      throw new NotFoundError("Variant not found.");
    }

    // Lock the parent product, then re-read the variant under the lock — a
    // competing delete of this same variant may have won while we waited.
    const product = await lockProduct(tx, variant.productId);

    const [stillExists] = await tx
      .select({ id: variants.id })
      .from(variants)
      .where(eq(variants.id, id))
      .limit(1);

    if (!stillExists) {
      throw new NotFoundError("Variant not found.");
    }

    if (product.status === "published") {
      const siblings = await tx
        .select({ id: variants.id })
        .from(variants)
        .where(eq(variants.product_id, variant.productId));

      if (siblings.length <= 1) {
        throw new InvariantError(
          "Cannot delete the only variant of a published product. Unpublish it first.",
        );
      }
    }

    // CASCADE removes variant_option_values and the inventory row (DEC-018).
    await tx.delete(variants).where(eq(variants.id, id));
  });
}
