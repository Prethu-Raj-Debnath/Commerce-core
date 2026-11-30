import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";

import { db } from "@/lib/db/client";
import { pgErrorCode } from "@/lib/db/errors";
import {
  cartItems,
  carts,
  orderItems,
  orders,
  payments,
  stripeEvents,
  users,
  variants,
} from "@/lib/db/schema";
import * as categoryService from "@/modules/catalog/services/category-service";
import * as productService from "@/modules/catalog/services/product-service";
import * as variantService from "@/modules/catalog/services/variant-service";
import { resetDatabase } from "@/test/db";

beforeEach(resetDatabase);

let sequence = 0;

async function makeUser() {
  const [user] = await db
    .insert(users)
    .values({
      name: "Schema Test",
      email: `schema-${++sequence}@example.com`,
    })
    .returning();
  return user;
}

async function makeVariant(label = `v${++sequence}`) {
  const category = await categoryService.createCategory({
    name: `Schema ${label}`,
    slug: `schema-${label}`,
  });
  const product = await productService.createProduct({
    name: `Schema Product ${label}`,
    slug: `schema-product-${label}`,
    categoryIds: [category.id],
  });
  return variantService.createVariant(product.id, {
    sku: `SCHEMA-${label}`,
    price: 500,
  });
}

async function makeCart(identity: { userId?: string; tokenHash?: string }) {
  const [cart] = await db
    .insert(carts)
    .values({
      user_id: identity.userId ?? null,
      token_hash: identity.tokenHash ?? null,
    })
    .returning();
  return cart;
}

async function makeOrder(overrides: Partial<typeof orders.$inferInsert> = {}) {
  const [order] = await db
    .insert(orders)
    .values({
      email: "buyer@example.com",
      subtotal: 1000,
      shipping_total: 500,
      total: 1500,
      shipping_name: "Buyer",
      shipping_line1: "1 Main St",
      shipping_city: "Town",
      shipping_postal_code: "12345",
      shipping_country: "US",
      ...overrides,
    })
    .returning();
  return order;
}

async function makeOrderItem(
  orderId: string,
  variantId: string,
  overrides: Partial<typeof orderItems.$inferInsert> = {},
) {
  const [item] = await db
    .insert(orderItems)
    .values({
      order_id: orderId,
      variant_id: variantId,
      product_name: "Snapshot product",
      variant_sku: "SNAPSHOT-1",
      unit_price: 500,
      quantity: 1,
      ...overrides,
    })
    .returning();
  return item;
}

function errorConstraint(error: unknown): string | undefined {
  let current: unknown = error;
  while (current instanceof Error) {
    const constraint = (current as Error & { constraint?: unknown }).constraint;
    if (typeof constraint === "string") {
      return constraint;
    }
    current = current.cause;
  }
  return undefined;
}

async function expectDbRejection(
  action: () => Promise<unknown>,
  constraint: string,
  code: string | readonly string[],
): Promise<void> {
  let failure: unknown;
  try {
    await action();
  } catch (error) {
    failure = error;
  }

  expect(failure).toBeDefined();
  expect(typeof code === "string" ? [code] : code).toContain(
    pgErrorCode(failure),
  );
  expect(errorConstraint(failure)).toBe(constraint);
}

describe("commerce schema constraints", () => {
  it("requires a cart to have exactly one identity", async () => {
    const user = await makeUser();

    await expectDbRejection(
      () =>
        db.insert(carts).values({ user_id: user.id, token_hash: "both" }),
      "carts_identity_exclusive",
      "23514",
    );

    await expectDbRejection(
      () => db.insert(carts).values({}),
      "carts_identity_exclusive",
      "23514",
    );
  });

  it("allows one cart per user and per token, and many guest carts", async () => {
    const user = await makeUser();
    await makeCart({ userId: user.id });

    await expectDbRejection(
      () => db.insert(carts).values({ user_id: user.id }),
      "carts_user_id_unique",
      "23505",
    );

    await makeCart({ tokenHash: "token-a" });

    await expectDbRejection(
      () => db.insert(carts).values({ token_hash: "token-a" }),
      "carts_token_hash_unique",
      "23505",
    );

    await db.insert(carts).values([
      { token_hash: "token-b" },
      { token_hash: "token-c" },
      { token_hash: "token-d" },
    ]);
    expect(await db.select().from(carts)).toHaveLength(5);
  });

  it("constrains cart item quantities and uniqueness", async () => {
    const cart = await makeCart({ tokenHash: "cart-c" });
    const variant = await makeVariant();

    await expectDbRejection(
      () =>
        db
          .insert(cartItems)
          .values({ cart_id: cart.id, variant_id: variant.id, quantity: 0 }),
      "cart_items_quantity_positive",
      "23514",
    );

    await expectDbRejection(
      () =>
        db
          .insert(cartItems)
          .values({ cart_id: cart.id, variant_id: variant.id, quantity: 1000 }),
      "cart_items_quantity_max",
      "23514",
    );

    await db
      .insert(cartItems)
      .values({ cart_id: cart.id, variant_id: variant.id, quantity: 1 });

    await expectDbRejection(
      () =>
        db
          .insert(cartItems)
          .values({ cart_id: cart.id, variant_id: variant.id, quantity: 2 }),
      "cart_items_cart_id_variant_id_pk",
      "23505",
    );
  });

  it("cascades cart items when the cart or variant is deleted", async () => {
    const firstCart = await makeCart({ tokenHash: "cart-d1" });
    const firstVariant = await makeVariant("d1");
    await db.insert(cartItems).values({
      cart_id: firstCart.id,
      variant_id: firstVariant.id,
      quantity: 1,
    });

    await db.delete(carts).where(eq(carts.id, firstCart.id));
    expect(await db.select().from(cartItems)).toHaveLength(0);

    const secondCart = await makeCart({ tokenHash: "cart-d2" });
    const secondVariant = await makeVariant("d2");
    await db.insert(cartItems).values({
      cart_id: secondCart.id,
      variant_id: secondVariant.id,
      quantity: 1,
    });

    await db.delete(variants).where(eq(variants.id, secondVariant.id));
    expect(await db.select().from(cartItems)).toHaveLength(0);
  });

  it("enforces order totals and assigns increasing order numbers", async () => {
    await expectDbRejection(
      () => makeOrder({ total: 1600 }),
      "orders_total_matches_sum",
      "23514",
    );

    const first = await makeOrder();
    const second = await makeOrder();

    expect(first.order_number).toBeGreaterThanOrEqual(1000);
    expect(second.order_number).toBe(first.order_number + 1);
  });

  it("enforces access token uniqueness but allows many NULL tokens", async () => {
    await makeOrder({ access_token: "guest-token" });

    await expectDbRejection(
      () => makeOrder({ access_token: "guest-token" }),
      "orders_access_token_unique",
      "23505",
    );

    await db.insert(orders).values([
      {
        email: "null-1@example.com",
        subtotal: 0,
        shipping_total: 0,
        total: 0,
        shipping_name: "Buyer",
        shipping_line1: "1 Main St",
        shipping_city: "Town",
        shipping_postal_code: "12345",
        shipping_country: "US",
      },
      {
        email: "null-2@example.com",
        subtotal: 0,
        shipping_total: 0,
        total: 0,
        shipping_name: "Buyer",
        shipping_line1: "1 Main St",
        shipping_city: "Town",
        shipping_postal_code: "12345",
        shipping_country: "US",
      },
      {
        email: "null-3@example.com",
        subtotal: 0,
        shipping_total: 0,
        total: 0,
        shipping_name: "Buyer",
        shipping_line1: "1 Main St",
        shipping_city: "Town",
        shipping_postal_code: "12345",
        shipping_country: "US",
      },
    ]);
    expect(await db.select().from(orders)).toHaveLength(4);
  });

  it("nulls order ownership and deletes the cart when a user is deleted", async () => {
    const user = await makeUser();
    const cart = await makeCart({ userId: user.id });
    const order = await makeOrder({ user_id: user.id, cart_id: cart.id });

    await db.delete(users).where(eq(users.id, user.id));

    const [survivingOrder] = await db
      .select()
      .from(orders)
      .where(eq(orders.id, order.id));
    expect(survivingOrder).toBeDefined();
    expect(survivingOrder.user_id).toBeNull();
    expect(await db.select().from(carts)).toHaveLength(0);
  });

  it("protects ordered variants and cascades order items on order delete", async () => {
    const variant = await makeVariant("g1");
    const order = await makeOrder();
    await makeOrderItem(order.id, variant.id);

    await expectDbRejection(
      () => db.delete(variants).where(eq(variants.id, variant.id)),
      "order_items_variant_id_variants_id_fk",
      // PostgreSQL 17+ reports RESTRICT as 23001 (restrict_violation);
      // 16 and older report 23503 (foreign_key_violation).
      ["23001", "23503"],
    );

    await expectDbRejection(
      () => makeOrderItem(order.id, variant.id),
      "order_items_order_id_variant_id_unique",
      "23505",
    );

    await db.delete(orders).where(eq(orders.id, order.id));
    expect(await db.select().from(orderItems)).toHaveLength(0);
  });

  it("enforces one payment per order and unique provider ids", async () => {
    const firstOrder = await makeOrder();
    const secondOrder = await makeOrder();
    const thirdOrder = await makeOrder();

    await db.insert(payments).values({
      order_id: firstOrder.id,
      amount: 1500,
      provider_session_id: "cs_1",
    });

    await expectDbRejection(
      () =>
        db.insert(payments).values({ order_id: firstOrder.id, amount: 1500 }),
      "payments_order_id_unique",
      "23505",
    );

    await expectDbRejection(
      () =>
        db.insert(payments).values({
          order_id: secondOrder.id,
          amount: 1500,
          provider_session_id: "cs_1",
        }),
      "payments_provider_session_id_unique",
      "23505",
    );

    await db.insert(payments).values([
      { order_id: secondOrder.id, amount: 1500 },
      { order_id: thirdOrder.id, amount: 1500 },
    ]);
    expect(await db.select().from(payments)).toHaveLength(3);
  });

  it("deduplicates stripe events with a unique constraint and DO NOTHING", async () => {
    await db
      .insert(stripeEvents)
      .values({ provider_event_id: "evt_1", type: "checkout.session.completed" });

    await expectDbRejection(
      () =>
        db
          .insert(stripeEvents)
          .values({
            provider_event_id: "evt_1",
            type: "checkout.session.expired",
          }),
      "stripe_events_provider_event_id_unique",
      "23505",
    );

    const claimed = await db
      .insert(stripeEvents)
      .values({ provider_event_id: "evt_1", type: "checkout.session.expired" })
      .onConflictDoNothing()
      .returning();
    expect(claimed).toHaveLength(0);
  });

  it("nulls orders.cart_id when the referenced cart is deleted", async () => {
    const cart = await makeCart({ tokenHash: "cart-j" });
    const order = await makeOrder({ cart_id: cart.id });

    await db.delete(carts).where(eq(carts.id, cart.id));

    const [survivingOrder] = await db
      .select()
      .from(orders)
      .where(eq(orders.id, order.id));
    expect(survivingOrder.cart_id).toBeNull();
  });
});
