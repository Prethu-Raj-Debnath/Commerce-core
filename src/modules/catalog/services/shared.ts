import { and, eq, getTableColumns, inArray, isNull } from "drizzle-orm";

import { BadRequestError, ConflictError, NotFoundError } from "@/lib/api/errors";
import { db } from "@/lib/db/client";
import {
  productImages,
  productOptionValues,
  productOptions,
  products,
  variantOptionValues,
  variants,
} from "@/lib/db/schema";
import type { DbExecutor } from "@/lib/db/types";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Per-product serialization point for catalog mutations that affect a
 * product's invariants (≥1 variant, ≥1 category) or its option-combination
 * uniqueness. Every such operation locks the product row first, inside its
 * transaction, so its check-then-write sequence is atomic per product.
 *
 * Only `products.id` is ever locked, and always before touching `variants` /
 * `product_categories`, so these operations cannot deadlock against each
 * other. Soft-deleted products are excluded so deleted items cannot be mutated.
 */
export async function lockProduct(tx: Transaction, productId: string) {
  const [row] = await tx
    .select()
    .from(products)
    .where(and(eq(products.id, productId), isNull(products.deleted_at)))
    .for("update")
    .limit(1);

  if (!row) {
    throw new NotFoundError("Product not found.");
  }
  return row;
}

export async function assertProductExists(
  productId: string,
  executor: DbExecutor = db,
): Promise<void> {
  const [row] = await executor
    .select({ id: products.id })
    .from(products)
    .where(and(eq(products.id, productId), isNull(products.deleted_at)))
    .limit(1);

  if (!row) {
    throw new NotFoundError("Product not found.");
  }
}

export async function getVariantOrThrow(
  variantId: string,
  executor: DbExecutor = db,
) {
  const [row] = await executor
    .select(getTableColumns(variants))
    .from(variants)
    .innerJoin(
      products,
      and(eq(variants.product_id, products.id), isNull(products.deleted_at)),
    )
    .where(eq(variants.id, variantId))
    .limit(1);

  if (!row) {
    throw new NotFoundError("Variant not found.");
  }
  return row;
}

function normalize(values: string[]): string {
  return [...new Set(values)].sort().join("|");
}

export async function assertOptionValuesBelongToProduct(
  productId: string,
  optionValueIds: string[],
  executor: DbExecutor = db,
): Promise<void> {
  if (optionValueIds.length === 0) {
    return;
  }

  if (new Set(optionValueIds).size !== optionValueIds.length) {
    throw new BadRequestError(
      "Duplicate option values are not allowed on a variant.",
    );
  }

  const rows = await executor
    .select({
      id: productOptionValues.id,
      optionId: productOptionValues.option_id,
    })
    .from(productOptionValues)
    .innerJoin(
      productOptions,
      eq(productOptionValues.option_id, productOptions.id),
    )
    .where(
      and(
        eq(productOptions.product_id, productId),
        inArray(productOptionValues.id, optionValueIds),
      ),
    );

  if (rows.length !== optionValueIds.length) {
    throw new BadRequestError(
      "One or more option values do not belong to this product.",
    );
  }

  const distinctOptions = new Set(rows.map((row) => row.optionId));
  if (distinctOptions.size !== rows.length) {
    throw new BadRequestError(
      "A variant cannot select more than one value for the same option.",
    );
  }
}

/**
 * The set of option values per variant must be unique within a product (an
 * app-level rule the join table can't express — see the ERD).
 */
export async function assertUniqueOptionCombination(
  productId: string,
  optionValueIds: string[],
  excludeVariantId?: string,
  executor: DbExecutor = db,
): Promise<void> {
  const target = normalize(optionValueIds);

  const siblings = await executor
    .select({ id: variants.id })
    .from(variants)
    .where(eq(variants.product_id, productId));

  const siblingIds = siblings
    .map((row) => row.id)
    .filter((id) => id !== excludeVariantId);

  if (siblingIds.length === 0) {
    return;
  }

  const links = await executor
    .select({
      variantId: variantOptionValues.variant_id,
      optionValueId: variantOptionValues.option_value_id,
    })
    .from(variantOptionValues)
    .where(inArray(variantOptionValues.variant_id, siblingIds));

  const byVariant = new Map<string, string[]>();
  for (const link of links) {
    const values = byVariant.get(link.variantId) ?? [];
    values.push(link.optionValueId);
    byVariant.set(link.variantId, values);
  }

  for (const values of byVariant.values()) {
    if (normalize(values) === target) {
      throw new ConflictError(
        "Another variant of this product already uses this option combination.",
      );
    }
  }
}

/** DEC-017: a variant's representative image should belong to its product. */
export async function assertImageBelongsToProduct(
  productId: string,
  imageId: string,
  executor: DbExecutor = db,
): Promise<void> {
  const [row] = await executor
    .select({ id: productImages.id })
    .from(productImages)
    .where(
      and(
        eq(productImages.id, imageId),
        eq(productImages.product_id, productId),
      ),
    )
    .limit(1);

  if (!row) {
    throw new BadRequestError("Image does not belong to this product.");
  }
}
