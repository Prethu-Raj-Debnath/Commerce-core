import { beforeEach, describe, expect, it } from "vitest";

import { ConflictError, InvariantError } from "@/lib/api/errors";
import { db } from "@/lib/db/client";
import { orderItems, orders, payments, users } from "@/lib/db/schema";
import * as categoryService from "@/modules/catalog/services/category-service";
import * as productService from "@/modules/catalog/services/product-service";
import * as variantService from "@/modules/catalog/services/variant-service";
import { generateGuestToken } from "@/modules/cart/guest-token";
import * as cartService from "@/modules/cart/services/cart-service";
import type { CartIdentity } from "@/modules/cart/services/cart-service";
import { createPendingOrder } from "@/modules/checkout/services/checkout-service";
import type { CheckoutInput } from "@/modules/checkout/validation";
import * as inventoryService from "@/modules/inventory/service";
import {
  concurrently,
  firstRejection,
  fulfilledCount,
} from "@/test/concurrency";
import { resetDatabase } from "@/test/db";

beforeEach(resetDatabase);

let sequence = 0;

async function makeUser() {
  const [user] = await db
    .insert(users)
    .values({
      name: "Concurrent Checkout User",
      email: `checkout-concurrent-${++sequence}@example.com`,
    })
    .returning();
  return user;
}

async function makeVariant(stock: number, price = 500) {
  const label = `cc${++sequence}`;
  const category = await categoryService.createCategory({
    name: `Checkout Concurrent ${label}`,
    slug: `checkout-concurrent-${label}`,
  });
  const product = await productService.createProduct({
    name: `Checkout Concurrent ${label}`,
    slug: `checkout-concurrent-product-${label}`,
    categoryIds: [category.id],
  });
  const variant = await variantService.createVariant(product.id, {
    sku: `CHECKOUT-CONCURRENT-${label}`,
    price,
  });
  await productService.publishProduct(product.id);
  await inventoryService.setQuantity(variant.id, stock);
  return variant;
}

function guestIdentity(): CartIdentity {
  const { tokenHash } = generateGuestToken();
  return { userId: null, guestTokenHash: tokenHash };
}

function validInput(): CheckoutInput {
  return {
    email: "buyer@example.com",
    shipping: {
      name: "Ada Lovelace",
      line1: "1 Analytical Way",
      line2: undefined,
      city: "London",
      region: undefined,
      postalCode: "SW1A 1AA",
      country: "GB",
    },
  };
}

async function counts() {
  return {
    orders: (await db.select().from(orders)).length,
    items: (await db.select().from(orderItems)).length,
    payments: (await db.select().from(payments)).length,
  };
}

describe("checkout T1 concurrency", () => {
  it("lets exactly one of two simultaneous checkouts of the same cart through", async () => {
    const user = await makeUser();
    const variant = await makeVariant(5);
    const identity = { userId: user.id, guestTokenHash: null };
    await cartService.addItem(identity, {
      variantId: variant.id,
      quantity: 2,
    });

    const results = await concurrently([
      () => createPendingOrder(identity, validInput()),
      () => createPendingOrder(identity, validInput()),
    ]);

    expect(fulfilledCount(results)).toBe(1);
    expect(firstRejection(results)).toBeInstanceOf(ConflictError);
    expect(await counts()).toEqual({ orders: 1, items: 1, payments: 1 });
    expect((await inventoryService.getStock(variant.id)).quantity).toBe(3);
  });

  it("lets exactly one of two buyers take the last unit", async () => {
    const variant = await makeVariant(1);
    const first = guestIdentity();
    const second = guestIdentity();
    await cartService.addItem(first, {
      variantId: variant.id,
      quantity: 1,
    });
    await cartService.addItem(second, {
      variantId: variant.id,
      quantity: 1,
    });

    const results = await concurrently([
      () => createPendingOrder(first, validInput()),
      () => createPendingOrder(second, validInput()),
    ]);

    expect(fulfilledCount(results)).toBe(1);
    expect(firstRejection(results)).toBeInstanceOf(InvariantError);
    expect((await inventoryService.getStock(variant.id)).quantity).toBe(0);
    expect(await counts()).toEqual({ orders: 1, items: 1, payments: 1 });
  });

  it("does not deadlock when two carts hold the same variants in opposite order", async () => {
    const firstVariant = await makeVariant(10);
    const secondVariant = await makeVariant(10);
    const firstGuest = guestIdentity();
    const secondGuest = guestIdentity();

    await cartService.addItem(firstGuest, {
      variantId: firstVariant.id,
      quantity: 1,
    });
    await cartService.addItem(firstGuest, {
      variantId: secondVariant.id,
      quantity: 1,
    });
    await cartService.addItem(secondGuest, {
      variantId: secondVariant.id,
      quantity: 1,
    });
    await cartService.addItem(secondGuest, {
      variantId: firstVariant.id,
      quantity: 1,
    });

    const results = await concurrently([
      () => createPendingOrder(firstGuest, validInput()),
      () => createPendingOrder(secondGuest, validInput()),
    ]);

    expect(results.every((result) => result.status === "fulfilled")).toBe(true);
    expect((await inventoryService.getStock(firstVariant.id)).quantity).toBe(8);
    expect((await inventoryService.getStock(secondVariant.id)).quantity).toBe(8);
    expect(await counts()).toEqual({ orders: 2, items: 4, payments: 2 });
  });

  it("accepts exactly three of five buyers for three units", async () => {
    const variant = await makeVariant(3);
    const guests = Array.from({ length: 5 }, () => guestIdentity());

    for (const guest of guests) {
      await cartService.addItem(guest, {
        variantId: variant.id,
        quantity: 1,
      });
    }

    const results = await concurrently(
      guests.map((guest) => () => createPendingOrder(guest, validInput())),
    );

    expect(fulfilledCount(results)).toBe(3);
    const rejections = results.filter((result) => result.status === "rejected");
    expect(rejections).toHaveLength(2);
    expect(
      rejections.every((result) => result.reason instanceof InvariantError),
    ).toBe(true);
    expect((await inventoryService.getStock(variant.id)).quantity).toBe(0);
    expect(await counts()).toEqual({ orders: 3, items: 3, payments: 3 });
  });
});
