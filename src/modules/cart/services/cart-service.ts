/**
 * Cart module service (DEC-033, DEC-036).
 *
 * Owns `carts` and `cart_items`. Display data and prices are never stored in
 * the cart — every view reads variants/products live (DEC-033), and only the
 * variant id plus an absolute quantity are persisted.
 *
 * Module boundaries (`docs/architecture/modules.md`): Cart depends on Catalog
 * for product/variant data and pricing. It uses Catalog's shared
 * `purchasableCondition()` and single option-label implementation; it never
 * calls into Inventory's service and never writes stock. The inventory read in
 * the cart view is a display-only, read-only join (missing row = 0), the same
 * sanctioned pattern storefront reads use.
 *
 * Concurrency: every cart mutation locks the `carts` row first (carts come
 * before inventory in the documented lock order; Cart never takes an inventory
 * lock). The line-count cap and the cumulative quantity guard are therefore
 * serialized per cart.
 */
import { and, asc, eq, inArray, or, sql, type SQL } from "drizzle-orm";
import type { ZodType } from "zod";

import {
  BadRequestError,
  InvariantError,
  NotFoundError,
} from "@/lib/api/errors";
import { siteConfig } from "@/lib/config/site";
import { db } from "@/lib/db/client";
import { isUniqueViolation } from "@/lib/db/errors";
import {
  cartItems,
  carts,
  inventory,
  productImages,
  products,
  variants,
} from "@/lib/db/schema";
import type { DbExecutor } from "@/lib/db/types";
import { purchasableCondition } from "@/modules/catalog/queries";
import { getVariantOptionLabels } from "@/modules/catalog/services/variant-service";
import {
  addCartItemSchema,
  updateCartItemSchema,
  type AddCartItemInput,
} from "../validation";

const MAX_CART_LINES = 50;
const MAX_LINE_QUANTITY = 999;
const GUEST_TOKEN_HASH_PATTERN = /^[0-9a-f]{64}$/;

/**
 * Module-local retry signal: the customer cart appeared after the initial
 * read, and locking it now would violate the ascending lock order. Thrown from
 * inside the merge transaction; `mergeGuestCart` retries once so the new row
 * is included in the initial read and locked in the correct order.
 */
class MergeRetrySignal extends Error {}

export type CartIdentity = {
  userId: string | null;
  guestTokenHash: string | null;
};

export type CartLineView = {
  variantId: string;
  productName: string;
  productSlug: string;
  sku: string;
  imageUrl: string | null;
  imageAlt: string | null;
  optionLabel: string | null;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
  purchasable: boolean;
  availableQuantity: number;
};

export type CartView = {
  lines: CartLineView[];
  itemCount: number;
  subtotal: number;
  currency: string;
};

type CartRow = typeof carts.$inferSelect;

function emptyCartView(): CartView {
  return {
    lines: [],
    itemCount: 0,
    subtotal: 0,
    currency: siteConfig.currency.code,
  };
}

function parseInput<T>(schema: ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new BadRequestError("Validation failed.", result.error.issues);
  }
  return result.data;
}

function assertGuestTokenHash(guestTokenHash: string): void {
  if (!GUEST_TOKEN_HASH_PATTERN.test(guestTokenHash)) {
    throw new BadRequestError("Invalid guest cart token.");
  }
}

function normalizeIdentity(identity: CartIdentity): CartIdentity {
  if (identity.guestTokenHash !== null) {
    assertGuestTokenHash(identity.guestTokenHash);
  }
  return identity;
}

async function findCustomerCart(
  executor: DbExecutor,
  userId: string,
): Promise<CartRow | null> {
  const [cart] = await executor
    .select()
    .from(carts)
    .where(eq(carts.user_id, userId))
    .limit(1);
  return cart ?? null;
}

async function findGuestCart(
  executor: DbExecutor,
  guestTokenHash: string,
): Promise<CartRow | null> {
  const [cart] = await executor
    .select()
    .from(carts)
    .where(eq(carts.token_hash, guestTokenHash))
    .limit(1);
  return cart ?? null;
}

async function findCart(
  executor: DbExecutor,
  identity: CartIdentity,
): Promise<CartRow | null> {
  if (identity.userId !== null) {
    return findCustomerCart(executor, identity.userId);
  }
  if (identity.guestTokenHash !== null) {
    return findGuestCart(executor, identity.guestTokenHash);
  }
  return null;
}

/**
 * Race-safe cart creation: two simultaneous first adds for the same user or
 * token both succeed through the unique constraint and end with one row.
 */
async function ensureCartId(
  executor: DbExecutor,
  identity: CartIdentity,
): Promise<string> {
  if (identity.userId !== null) {
    await executor
      .insert(carts)
      .values({ user_id: identity.userId })
      .onConflictDoNothing({ target: carts.user_id });
    const cart = await findCustomerCart(executor, identity.userId);
    if (!cart) {
      throw new InvariantError("Could not create the cart.");
    }
    return cart.id;
  }

  if (identity.guestTokenHash !== null) {
    await executor
      .insert(carts)
      .values({ token_hash: identity.guestTokenHash })
      .onConflictDoNothing({ target: carts.token_hash });
    const cart = await findGuestCart(executor, identity.guestTokenHash);
    if (!cart) {
      throw new InvariantError("Could not create the cart.");
    }
    return cart.id;
  }

  throw new BadRequestError("A signed-in user or guest cart token is required.");
}

async function lockCartRow(
  executor: DbExecutor,
  cartId: string,
): Promise<void> {
  await executor
    .select({ id: carts.id })
    .from(carts)
    .where(eq(carts.id, cartId))
    .for("update")
    .limit(1);
}

async function lockCartByIdentity(
  executor: DbExecutor,
  identity: CartIdentity,
): Promise<CartRow | null> {
  if (identity.userId !== null) {
    const [cart] = await executor
      .select()
      .from(carts)
      .where(eq(carts.user_id, identity.userId))
      .for("update")
      .limit(1);
    return cart ?? null;
  }

  if (identity.guestTokenHash !== null) {
    const [cart] = await executor
      .select()
      .from(carts)
      .where(eq(carts.token_hash, identity.guestTokenHash))
      .for("update")
      .limit(1);
    return cart ?? null;
  }

  return null;
}

export type CheckoutCartLine = {
  variantId: string;
  quantity: number;
  productName: string;
  sku: string;
  unitPrice: number;
  purchasable: boolean;
};

/**
 * The cart id owned by an identity, or null. Read-only: no lock, no merge, no
 * creation — used by the DEC-037 pre-T1 supersede lookup before any
 * transaction opens.
 */
export async function findCartIdForIdentity(
  executor: DbExecutor,
  identity: CartIdentity,
): Promise<string | null> {
  const normalized = normalizeIdentity(identity);
  const cart = await findCart(executor, normalized);
  return cart?.id ?? null;
}

export type LockedCheckoutCart = {
  cartId: string;
  lines: CheckoutCartLine[];
};

/**
 * Read-and-lock a cart for checkout (checkout-flow.md T1 step 2), on the
 * caller's transaction. Locks the cart row FOR UPDATE so simultaneous
 * checkouts from the same cart serialize, then reads live line data (prices
 * are never stored on cart rows). Never writes and never merges — Checkout
 * merges first because a merge must commit before T1 opens.
 */
export async function lockCartForCheckout(
  executor: DbExecutor,
  identity: CartIdentity,
): Promise<LockedCheckoutCart | null> {
  const normalized = normalizeIdentity(identity);
  const cart = await lockCartByIdentity(executor, normalized);
  if (!cart) {
    return null;
  }

  const rows = await executor
    .select({
      variantId: cartItems.variant_id,
      quantity: cartItems.quantity,
      productName: products.name,
      sku: variants.sku,
      unitPrice: variants.price,
    })
    .from(cartItems)
    .innerJoin(variants, eq(variants.id, cartItems.variant_id))
    .innerJoin(products, eq(products.id, variants.product_id))
    .where(eq(cartItems.cart_id, cart.id))
    .orderBy(asc(cartItems.created_at), asc(cartItems.variant_id));

  const variantIds = rows.map((row) => row.variantId);
  const purchasableIds = new Set<string>();
  if (variantIds.length > 0) {
    // Reuse Catalog's single purchasability definition (DEC-015) rather than
    // reimplementing the three-way check.
    const purchasableRows = await executor
      .select({ id: variants.id })
      .from(variants)
      .innerJoin(products, eq(products.id, variants.product_id))
      .where(and(inArray(variants.id, variantIds), purchasableCondition()));

    for (const row of purchasableRows) {
      purchasableIds.add(row.id);
    }
  }

  return {
    cartId: cart.id,
    lines: rows.map((row) => ({
      ...row,
      purchasable: purchasableIds.has(row.variantId),
    })),
  };
}

async function touchCart(executor: DbExecutor, cartId: string): Promise<void> {
  await executor
    .update(carts)
    .set({ updated_at: new Date() })
    .where(eq(carts.id, cartId));
}

/**
 * Resolve the identity a write acts on. A request carrying both parts merges
 * the guest cart into the customer's first (lazy merge, DEC-033) and then
 * continues against the customer cart only.
 */
async function resolveWriteIdentity(
  identity: CartIdentity,
): Promise<CartIdentity> {
  const normalized = normalizeIdentity(identity);

  if (normalized.userId === null && normalized.guestTokenHash === null) {
    throw new BadRequestError(
      "A signed-in user or guest cart token is required.",
    );
  }

  if (normalized.userId !== null && normalized.guestTokenHash !== null) {
    await mergeGuestCart(normalized.userId, normalized.guestTokenHash);
    return { userId: normalized.userId, guestTokenHash: null };
  }

  return normalized;
}

/** DEC-015 visibility check only — Cart never validates stock. */
async function assertPurchasableVariant(variantId: string): Promise<void> {
  const [row] = await db
    .select({ id: variants.id })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.product_id))
    .where(and(eq(variants.id, variantId), purchasableCondition()))
    .limit(1);

  if (!row) {
    // Same error for missing and non-purchasable so existence is not leaked.
    throw new NotFoundError("Variant not found.");
  }
}

async function findPurchasableVariantIds(
  variantIds: string[],
): Promise<Set<string>> {
  if (variantIds.length === 0) {
    return new Set();
  }

  const rows = await db
    .select({ id: variants.id })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.product_id))
    .where(and(inArray(variants.id, variantIds), purchasableCondition()));

  return new Set(rows.map((row) => row.id));
}

async function readCartView(identity: CartIdentity): Promise<CartView> {
  const cart = await findCart(db, identity);
  if (!cart) {
    return emptyCartView();
  }

  const rows = await db
    .select({
      variantId: cartItems.variant_id,
      quantity: cartItems.quantity,
      productId: products.id,
      productName: products.name,
      productSlug: products.slug,
      sku: variants.sku,
      variantImageId: variants.image_id,
      unitPrice: variants.price,
      availableQuantity: sql<number>`coalesce(${inventory.quantity}, 0)`,
    })
    .from(cartItems)
    .innerJoin(variants, eq(variants.id, cartItems.variant_id))
    .innerJoin(products, eq(products.id, variants.product_id))
    .leftJoin(inventory, eq(inventory.variant_id, cartItems.variant_id))
    .where(eq(cartItems.cart_id, cart.id))
    .orderBy(asc(cartItems.created_at), asc(cartItems.variant_id));

  const variantIds = rows.map((row) => row.variantId);
  const productIds = [...new Set(rows.map((row) => row.productId))];
  const [purchasableIds, optionLabels, images] = await Promise.all([
    findPurchasableVariantIds(variantIds),
    getVariantOptionLabels(variantIds),
    productIds.length === 0
      ? Promise.resolve([])
      : db
          .select({
            id: productImages.id,
            productId: productImages.product_id,
            url: productImages.url,
            altText: productImages.alt_text,
          })
          .from(productImages)
          .where(inArray(productImages.product_id, productIds))
          .orderBy(asc(productImages.sort_order), asc(productImages.id)),
  ]);

  // Same image selection as storefront reads: the variant's own image when
  // set, otherwise the product's first gallery image (sort_order, id).
  const primaryImageByProduct = new Map<
    string,
    { url: string; altText: string | null }
  >();
  const imageById = new Map<
    string,
    { url: string; altText: string | null }
  >();
  for (const image of images) {
    imageById.set(image.id, image);
    if (!primaryImageByProduct.has(image.productId)) {
      primaryImageByProduct.set(image.productId, image);
    }
  }

  const lines: CartLineView[] = rows.map((row) => {
    const lineTotal = row.unitPrice * row.quantity;
    const purchasable = purchasableIds.has(row.variantId);
    const image =
      (row.variantImageId !== null
        ? imageById.get(row.variantImageId)
        : undefined) ??
      primaryImageByProduct.get(row.productId) ??
      null;

    return {
      variantId: row.variantId,
      productName: row.productName,
      productSlug: row.productSlug,
      sku: row.sku,
      imageUrl: image?.url ?? null,
      imageAlt: image?.altText ?? null,
      optionLabel: optionLabels.get(row.variantId) ?? null,
      unitPrice: row.unitPrice,
      quantity: row.quantity,
      lineTotal,
      purchasable,
      availableQuantity: row.availableQuantity,
    };
  });

  return {
    lines,
    // itemCount covers every line; subtotal covers purchasable lines only.
    itemCount: lines.reduce((sum, line) => sum + line.quantity, 0),
    subtotal: lines.reduce(
      (sum, line) => sum + (line.purchasable ? line.lineTotal : 0),
      0,
    ),
    currency: siteConfig.currency.code,
  };
}

export async function getCart(identity: CartIdentity): Promise<CartView> {
  const normalized = normalizeIdentity(identity);

  if (normalized.userId === null && normalized.guestTokenHash === null) {
    return emptyCartView();
  }

  if (normalized.userId !== null && normalized.guestTokenHash !== null) {
    await mergeGuestCart(normalized.userId, normalized.guestTokenHash);
    return readCartView({ userId: normalized.userId, guestTokenHash: null });
  }

  return readCartView(normalized);
}

/**
 * Total item quantity for an identity — the header badge's read path.
 *
 * Read-only: never merges, creates, or locks a cart, and never touches cookies
 * (a Server Component cannot). A signed-in visitor can still hold a guest cart
 * cookie until the lazy merge runs (DEC-033); both carts are summed then, which
 * agrees with the merge because it adds quantities. Those totals diverge only
 * at the merge's per-line (999) and line-count (50) caps. No identity or no
 * cart means 0.
 */
export async function getCartItemCount(
  identity: CartIdentity,
): Promise<number> {
  const normalized = normalizeIdentity(identity);

  const conditions: SQL[] = [];
  if (normalized.userId !== null) {
    conditions.push(eq(carts.user_id, normalized.userId));
  }
  if (normalized.guestTokenHash !== null) {
    conditions.push(eq(carts.token_hash, normalized.guestTokenHash));
  }
  if (conditions.length === 0) {
    return 0;
  }

  const [row] = await db
    .select({
      total: sql<number>`coalesce(sum(${cartItems.quantity}), 0)::int`,
    })
    .from(cartItems)
    .innerJoin(carts, eq(carts.id, cartItems.cart_id))
    .where(or(...conditions));

  return row?.total ?? 0;
}

export async function addItem(
  identity: CartIdentity,
  input: AddCartItemInput,
): Promise<CartView> {
  const identityForWrite = await resolveWriteIdentity(identity);
  const parsed = parseInput(addCartItemSchema, input);

  await assertPurchasableVariant(parsed.variantId);

  await db.transaction(async (tx) => {
    const cartId = await ensureCartId(tx, identityForWrite);
    await lockCartRow(tx, cartId);

    const [existing] = await tx
      .select({ quantity: cartItems.quantity })
      .from(cartItems)
      .where(
        and(
          eq(cartItems.cart_id, cartId),
          eq(cartItems.variant_id, parsed.variantId),
        ),
      )
      .limit(1);

    if (!existing) {
      const [countRow] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(cartItems)
        .where(eq(cartItems.cart_id, cartId));

      if ((countRow?.count ?? 0) >= MAX_CART_LINES) {
        throw new InvariantError(
          `Cart is full (maximum ${MAX_CART_LINES} lines).`,
        );
      }
    }

    // The cumulative guard lives in the conflict update's WHERE, so a CHECK
    // violation can never surface as a 500 and nothing is ever clamped.
    const [row] = await tx
      .insert(cartItems)
      .values({
        cart_id: cartId,
        variant_id: parsed.variantId,
        quantity: parsed.quantity,
      })
      .onConflictDoUpdate({
        target: [cartItems.cart_id, cartItems.variant_id],
        set: {
          quantity: sql`${cartItems.quantity} + ${parsed.quantity}`,
          updated_at: new Date(),
        },
        setWhere: sql`${cartItems.quantity} + ${parsed.quantity} <= ${MAX_LINE_QUANTITY}`,
      })
      .returning({ variantId: cartItems.variant_id });

    if (!row) {
      throw new InvariantError(
        `Cart line quantity cannot exceed ${MAX_LINE_QUANTITY}.`,
      );
    }

    await touchCart(tx, cartId);
  });

  return readCartView(identityForWrite);
}

export async function setItemQuantity(
  identity: CartIdentity,
  variantId: string,
  quantity: number,
): Promise<CartView> {
  const identityForWrite = await resolveWriteIdentity(identity);
  const parsed = parseInput(updateCartItemSchema, { quantity });

  await db.transaction(async (tx) => {
    const cart = await lockCartByIdentity(tx, identityForWrite);
    if (!cart) {
      throw new NotFoundError("Cart item not found.");
    }

    const [row] = await tx
      .update(cartItems)
      .set({ quantity: parsed.quantity, updated_at: new Date() })
      .where(
        and(
          eq(cartItems.cart_id, cart.id),
          eq(cartItems.variant_id, variantId),
        ),
      )
      .returning({ variantId: cartItems.variant_id });

    if (!row) {
      throw new NotFoundError("Cart item not found.");
    }

    await touchCart(tx, cart.id);
  });

  return readCartView(identityForWrite);
}

export async function removeItem(
  identity: CartIdentity,
  variantId: string,
): Promise<CartView> {
  const identityForWrite = await resolveWriteIdentity(identity);

  await db.transaction(async (tx) => {
    const cart = await lockCartByIdentity(tx, identityForWrite);
    if (!cart) {
      return;
    }

    const removed = await tx
      .delete(cartItems)
      .where(
        and(
          eq(cartItems.cart_id, cart.id),
          eq(cartItems.variant_id, variantId),
        ),
      )
      .returning({ variantId: cartItems.variant_id });

    if (removed.length > 0) {
      await touchCart(tx, cart.id);
    }
  });

  return readCartView(identityForWrite);
}

/**
 * Delete the cart lines that a paid order purchased (checkout-flow.md
 * `pending → paid`). Runs inside Checkout's webhook transaction and deletes
 * only the ordered `variant_id`s; lines added after checkout survive.
 *
 * Deliberately does not lock, touch, or update the `carts` row: the webhook
 * lock order is orders → cart_items, and a cart-row lock here would invert the
 * documented order. An empty variant list is a no-op.
 */
export async function removePurchasedLines(
  executor: DbExecutor,
  cartId: string,
  variantIds: string[],
): Promise<void> {
  if (variantIds.length === 0) {
    return;
  }

  await executor
    .delete(cartItems)
    .where(
      and(
        eq(cartItems.cart_id, cartId),
        inArray(cartItems.variant_id, variantIds),
      ),
    );
}

/**
 * Move a guest cart's lines into the customer's cart (DEC-033), inside one
 * transaction that locks both cart rows in ascending id order first (the
 * documented lock order) and re-reads them under the lock.
 *
 * Limits never throw here: quantities cap at 999 and guest-only lines beyond
 * the 50-line cap are dropped. The whole operation is idempotent — a missing
 * or already-merged guest cart is a no-op.
 */
export async function mergeGuestCart(
  userId: string,
  guestTokenHash: string,
): Promise<void> {
  assertGuestTokenHash(guestTokenHash);

  try {
    await mergeGuestCartOnce(userId, guestTokenHash);
  } catch (error) {
    // Two races retry once: a concurrent add may create the customer cart
    // between our first read and the adoption UPDATE (unique violation), or
    // the cart may appear while this transaction waits on the guest lock
    // (MergeRetrySignal). The retry sees the customer cart in the initial read
    // and locks both rows in ascending order. A second failure propagates.
    if (!(error instanceof MergeRetrySignal) && !isUniqueViolation(error)) {
      throw error;
    }
    await mergeGuestCartOnce(userId, guestTokenHash);
  }
}

async function mergeGuestCartOnce(
  userId: string,
  guestTokenHash: string,
): Promise<void> {
  const [initialCustomer, initialGuest] = await Promise.all([
    findCustomerCart(db, userId),
    findGuestCart(db, guestTokenHash),
  ]);

  if (!initialGuest) {
    return;
  }

  const lockIds = [initialCustomer?.id, initialGuest.id]
    .filter((id): id is string => typeof id === "string")
    .sort();

  await db.transaction(async (tx) => {
    for (const cartId of lockIds) {
      await lockCartRow(tx, cartId);
    }

    // Re-read under the locks: both rows may have changed or disappeared while
    // this transaction waited.
    const customer = await findCustomerCart(tx, userId);
    const guest = await findGuestCart(tx, guestTokenHash);

    if (!guest) {
      return;
    }

    if (!customer) {
      // Adopt: the guest cart becomes the customer's, lines untouched.
      await tx
        .update(carts)
        .set({
          user_id: userId,
          token_hash: null,
          updated_at: new Date(),
        })
        .where(eq(carts.id, guest.id));
      return;
    }

    if (!lockIds.includes(customer.id)) {
      // The customer cart appeared after the initial read. Locking it here
      // would take a lower id after the guest cart is already locked, so
      // abort and let mergeGuestCart retry with a fresh initial read.
      throw new MergeRetrySignal();
    }

    await mergeIntoCustomer(tx, customer.id, guest.id);
    await tx.delete(carts).where(eq(carts.id, guest.id));
    await touchCart(tx, customer.id);
  });
}

async function mergeIntoCustomer(
  executor: DbExecutor,
  customerCartId: string,
  guestCartId: string,
): Promise<void> {
  const guestLines = await executor
    .select({
      variantId: cartItems.variant_id,
      quantity: cartItems.quantity,
    })
    .from(cartItems)
    .where(eq(cartItems.cart_id, guestCartId))
    .orderBy(asc(cartItems.created_at), asc(cartItems.variant_id));

  const customerLines = await executor
    .select({ variantId: cartItems.variant_id })
    .from(cartItems)
    .where(eq(cartItems.cart_id, customerCartId));

  const customerVariants = new Set(
    customerLines.map((line) => line.variantId),
  );
  let distinctLines = customerVariants.size;

  // Existing customer lines are always kept; quantities cap at 999.
  for (const line of guestLines) {
    if (!customerVariants.has(line.variantId)) {
      continue;
    }
    await executor
      .update(cartItems)
      .set({
        quantity: sql`least(${cartItems.quantity} + ${line.quantity}, ${MAX_LINE_QUANTITY})`,
        updated_at: new Date(),
      })
      .where(
        and(
          eq(cartItems.cart_id, customerCartId),
          eq(cartItems.variant_id, line.variantId),
        ),
      );
  }

  // Guest-only lines follow in cart_items.created_at order until the cap.
  for (const line of guestLines) {
    if (customerVariants.has(line.variantId)) {
      continue;
    }
    if (distinctLines >= MAX_CART_LINES) {
      break;
    }
    await executor.insert(cartItems).values({
      cart_id: customerCartId,
      variant_id: line.variantId,
      quantity: Math.min(line.quantity, MAX_LINE_QUANTITY),
    });
    customerVariants.add(line.variantId);
    distinctLines += 1;
  }
}
