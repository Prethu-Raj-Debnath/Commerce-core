import { and, eq, inArray } from "drizzle-orm";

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

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Per-product serialization point for catalog mutations that affect a
 * product's invariants (≥1 variant, ≥1 category) or its option-combination
 * uniqueness. Every such operation locks the product row first, inside its
 * transaction, so its check-then-write sequence is atomic per product.
 *
 * Only `products.id` is ever locked, and always before touching `variants` /
 * `product_categories`, so these operations cannot deadlock against each
 * other. The product must exist for any of them, so the lock always targets a
 * real row.
 */
export async function lockProduct(tx: Transaction, productId: string) {
  const [row] = await tx
    .select()
    .from(products)
    .where(eq(products.id, productId))
    .for("update")
    .limit(1);

  if (!row) {
    throw new NotFoundError("Product not found.");
  }
  return row;
}

export async function assertProductExists(productId: string): Promise<void> {
  const [row] = await db
    .select({ id: products.id })
    .from(products)
    .where(eq(products.id, productId))
    .limit(1);

  if (!row) {
    throw new NotFoundError("Product not found.");
  }
}

export async function getVariantOrThrow(variantId: string) {
  const [row] = await db
    .select()
    .from(variants)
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
): Promise<void> {
  if (optionValueIds.length === 0) {
    return;
  }

  const rows = await db
    .select({ id: productOptionValues.id })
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

  if (rows.length !== new Set(optionValueIds).size) {
    throw new BadRequestError(
      "One or more option values do not belong to this product.",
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
): Promise<void> {
  const target = normalize(optionValueIds);

  const siblings = await db
    .select({ id: variants.id })
    .from(variants)
    .where(eq(variants.product_id, productId));

  const siblingIds = siblings
    .map((row) => row.id)
    .filter((id) => id !== excludeVariantId);

  if (siblingIds.length === 0) {
    return;
  }

  const links = await db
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
): Promise<void> {
  const [row] = await db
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
