import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";

import { db } from "@/lib/db/client";
import { cartItems, carts, users, variants } from "@/lib/db/schema";
import * as categoryService from "@/modules/catalog/services/category-service";
import * as productService from "@/modules/catalog/services/product-service";
import * as variantService from "@/modules/catalog/services/variant-service";
import { generateGuestToken } from "@/modules/cart/guest-token";
import * as cartService from "@/modules/cart/services/cart-service";
import { concurrently, fulfilledCount } from "@/test/concurrency";
import { resetDatabase } from "@/test/db";

beforeEach(resetDatabase);

let sequence = 0;

async function makeUser() {
  const [user] = await db
    .insert(users)
    .values({
      name: "Merge User",
      email: `merge-${++sequence}@example.com`,
    })
    .returning();
  return user;
}

function guestIdentity() {
  const { tokenHash } = generateGuestToken();
  return {
    identity: { userId: null, guestTokenHash: tokenHash },
    tokenHash,
  };
}

async function makeVariant() {
  const label = `m${++sequence}`;
  const category = await categoryService.createCategory({
    name: `Merge ${label}`,
    slug: `merge-${label}`,
  });
  const product = await productService.createProduct({
    name: `Merge Product ${label}`,
    slug: `merge-product-${label}`,
    categoryIds: [category.id],
  });
  const variant = await variantService.createVariant(product.id, {
    sku: `MERGE-${label}`,
    price: 500,
  });
  await productService.publishProduct(product.id);
  return variant;
}

async function makeBulkVariants(count: number) {
  const label = `mb${++sequence}`;
  const category = await categoryService.createCategory({
    name: `Merge Bulk ${label}`,
    slug: `merge-bulk-${label}`,
  });
  const product = await productService.createProduct({
    name: `Merge Bulk ${label}`,
    slug: `merge-bulk-product-${label}`,
    categoryIds: [category.id],
  });
  const rows = await db
    .insert(variants)
    .values(
      Array.from({ length: count }, (_, index) => ({
        product_id: product.id,
        sku: `MERGE-BULK-${label}-${index}`,
        price: 100,
      })),
    )
    .returning();
  await productService.publishProduct(product.id);
  return rows;
}

async function linesForCart(cartId: string) {
  return db.select().from(cartItems).where(eq(cartItems.cart_id, cartId));
}

async function customerCart(userId: string) {
  const [cart] = await db
    .select()
    .from(carts)
    .where(eq(carts.user_id, userId));
  return cart ?? null;
}

describe("guest cart merge", () => {
  it("adopts the guest cart when the customer has none", async () => {
    const user = await makeUser();
    const variant = await makeVariant();
    const guest = guestIdentity();

    await cartService.addItem(guest.identity, {
      variantId: variant.id,
      quantity: 2,
    });
    const [guestCart] = await db.select().from(carts);

    await cartService.mergeGuestCart(user.id, guest.tokenHash);

    const rows = await db.select().from(carts);
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe(guestCart.id);
    expect(rows[0].user_id).toBe(user.id);
    expect(rows[0].token_hash).toBeNull();

    const lines = await linesForCart(guestCart.id);
    expect(lines).toHaveLength(1);
    expect(lines[0].quantity).toBe(2);
  });

  it("sums quantities per variant and deletes the guest cart", async () => {
    const user = await makeUser();
    const first = await makeVariant();
    const second = await makeVariant();
    const guest = guestIdentity();

    await cartService.addItem(
      { userId: user.id, guestTokenHash: null },
      { variantId: first.id, quantity: 2 },
    );
    await cartService.addItem(guest.identity, {
      variantId: first.id,
      quantity: 3,
    });
    await cartService.addItem(guest.identity, {
      variantId: second.id,
      quantity: 1,
    });

    await cartService.mergeGuestCart(user.id, guest.tokenHash);

    expect(await db.select().from(carts)).toHaveLength(1);
    const cart = await customerCart(user.id);
    expect(cart).not.toBeNull();
    const lines = await linesForCart(cart!.id);
    expect(lines).toHaveLength(2);
    expect(lines.find((line) => line.variant_id === first.id)?.quantity).toBe(5);
    expect(lines.find((line) => line.variant_id === second.id)?.quantity).toBe(1);
  });

  it("caps merged line quantities at 999", async () => {
    const user = await makeUser();
    const variant = await makeVariant();
    const guest = guestIdentity();

    await cartService.addItem(
      { userId: user.id, guestTokenHash: null },
      { variantId: variant.id, quantity: 998 },
    );
    await cartService.addItem(guest.identity, {
      variantId: variant.id,
      quantity: 5,
    });

    await cartService.mergeGuestCart(user.id, guest.tokenHash);

    const cart = await customerCart(user.id);
    const lines = await linesForCart(cart!.id);
    expect(lines).toHaveLength(1);
    expect(lines[0].quantity).toBe(999);
  });

  it("caps distinct lines at 50, keeping customer lines and dropping guest overflow", async () => {
    const user = await makeUser();
    const bulk = await makeBulkVariants(60);
    const { tokenHash } = guestIdentity();

    // Direct fixture setup: 49 customer lines and a guest cart with two shared
    // variants plus four guest-only lines, with explicit creation order.
    const [customerCart] = await db
      .insert(carts)
      .values({ user_id: user.id })
      .returning();
    await db.insert(cartItems).values(
      bulk.slice(0, 49).map((variant) => ({
        cart_id: customerCart.id,
        variant_id: variant.id,
        quantity: 1,
      })),
    );

    const [guestCart] = await db
      .insert(carts)
      .values({ token_hash: tokenHash })
      .returning();
    const base = Date.now();
    const guestLines = [
      { variantId: bulk[0].id, quantity: 2 },
      { variantId: bulk[1].id, quantity: 2 },
      { variantId: bulk[49].id, quantity: 1 },
      { variantId: bulk[50].id, quantity: 1 },
      { variantId: bulk[51].id, quantity: 1 },
      { variantId: bulk[52].id, quantity: 1 },
    ];
    await db.insert(cartItems).values(
      guestLines.map((line, index) => ({
        cart_id: guestCart.id,
        variant_id: line.variantId,
        quantity: line.quantity,
        created_at: new Date(base + index * 1000),
      })),
    );

    await cartService.mergeGuestCart(user.id, tokenHash);

    const merged = await linesForCart(customerCart.id);
    expect(merged).toHaveLength(50);
    expect(
      merged.find((line) => line.variant_id === bulk[0].id)?.quantity,
    ).toBe(3);
    expect(
      merged.find((line) => line.variant_id === bulk[1].id)?.quantity,
    ).toBe(3);
    expect(merged.some((line) => line.variant_id === bulk[48].id)).toBe(true);
    expect(merged.some((line) => line.variant_id === bulk[49].id)).toBe(true);
    expect(merged.some((line) => line.variant_id === bulk[50].id)).toBe(false);
    expect(merged.some((line) => line.variant_id === bulk[51].id)).toBe(false);
    expect(merged.some((line) => line.variant_id === bulk[52].id)).toBe(false);
    expect(await db.select().from(carts)).toHaveLength(1);
  });

  it("no-ops for a missing or already-merged guest cart", async () => {
    const user = await makeUser();
    const { tokenHash } = guestIdentity();

    await cartService.mergeGuestCart(user.id, tokenHash);
    expect(await db.select().from(carts)).toHaveLength(0);

    const variant = await makeVariant();
    const guest = guestIdentity();
    await cartService.addItem(guest.identity, {
      variantId: variant.id,
      quantity: 2,
    });

    await cartService.mergeGuestCart(user.id, guest.tokenHash);
    await cartService.mergeGuestCart(user.id, guest.tokenHash);

    expect(await db.select().from(carts)).toHaveLength(1);
    const cart = await customerCart(user.id);
    const lines = await linesForCart(cart!.id);
    expect(lines).toHaveLength(1);
    expect(lines[0].quantity).toBe(2);
  });

  it("merges lazily on a signed-in call with both identity parts", async () => {
    const user = await makeUser();
    const first = await makeVariant();
    const second = await makeVariant();
    const guest = guestIdentity();

    await cartService.addItem(
      { userId: user.id, guestTokenHash: null },
      { variantId: first.id, quantity: 1 },
    );
    await cartService.addItem(guest.identity, {
      variantId: first.id,
      quantity: 2,
    });
    await cartService.addItem(guest.identity, {
      variantId: second.id,
      quantity: 4,
    });

    const view = await cartService.getCart({
      userId: user.id,
      guestTokenHash: guest.tokenHash,
    });

    expect(view.lines).toHaveLength(2);
    expect(view.lines.find((line) => line.variantId === first.id)?.quantity).toBe(3);
    expect(view.lines.find((line) => line.variantId === second.id)?.quantity).toBe(4);
    expect(await db.select().from(carts)).toHaveLength(1);
  });

  it("is idempotent when merged twice", async () => {
    const user = await makeUser();
    const variant = await makeVariant();
    const guest = guestIdentity();

    await cartService.addItem(
      { userId: user.id, guestTokenHash: null },
      { variantId: variant.id, quantity: 1 },
    );
    await cartService.addItem(guest.identity, {
      variantId: variant.id,
      quantity: 2,
    });

    await cartService.mergeGuestCart(user.id, guest.tokenHash);
    await cartService.mergeGuestCart(user.id, guest.tokenHash);

    const cart = await customerCart(user.id);
    const lines = await linesForCart(cart!.id);
    expect(lines).toHaveLength(1);
    expect(lines[0].quantity).toBe(3);
    expect(await db.select().from(carts)).toHaveLength(1);
  });

  it("produces one merged state under two simultaneous merges", async () => {
    const user = await makeUser();
    const variant = await makeVariant();
    const guest = guestIdentity();

    await cartService.addItem(
      { userId: user.id, guestTokenHash: null },
      { variantId: variant.id, quantity: 1 },
    );
    await cartService.addItem(guest.identity, {
      variantId: variant.id,
      quantity: 2,
    });

    const results = await concurrently([
      () => cartService.mergeGuestCart(user.id, guest.tokenHash),
      () => cartService.mergeGuestCart(user.id, guest.tokenHash),
    ]);

    expect(fulfilledCount(results)).toBe(2);
    expect(await db.select().from(carts)).toHaveLength(1);
    const cart = await customerCart(user.id);
    const lines = await linesForCart(cart!.id);
    expect(lines).toHaveLength(1);
    expect(lines[0].quantity).toBe(3);
  });

  it("loses no increments when a merge races an add on the customer cart", async () => {
    const user = await makeUser();
    const variant = await makeVariant();
    const guest = guestIdentity();

    await cartService.addItem(
      { userId: user.id, guestTokenHash: null },
      { variantId: variant.id, quantity: 5 },
    );
    await cartService.addItem(guest.identity, {
      variantId: variant.id,
      quantity: 3,
    });

    const results = await concurrently([
      () => cartService.mergeGuestCart(user.id, guest.tokenHash),
      () =>
        cartService.addItem(
          { userId: user.id, guestTokenHash: null },
          { variantId: variant.id, quantity: 1 },
        ),
    ]);

    expect(fulfilledCount(results)).toBe(2);
    expect(await db.select().from(carts)).toHaveLength(1);
    const cart = await customerCart(user.id);
    const lines = await linesForCart(cart!.id);
    expect(lines).toHaveLength(1);
    expect(lines[0].quantity).toBe(9);
  });
});
