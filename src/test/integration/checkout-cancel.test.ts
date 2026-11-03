import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";

import { db } from "@/lib/db/client";
import { cartItems, orders, payments } from "@/lib/db/schema";
import * as categoryService from "@/modules/catalog/services/category-service";
import * as productService from "@/modules/catalog/services/product-service";
import * as variantService from "@/modules/catalog/services/variant-service";
import { generateGuestToken } from "@/modules/cart/guest-token";
import * as cartService from "@/modules/cart/services/cart-service";
import type { CartIdentity } from "@/modules/cart/services/cart-service";
import {
  cancelPendingOrder,
  createPendingOrder,
} from "@/modules/checkout/services/checkout-service";
import type { CheckoutInput } from "@/modules/checkout/validation";
import * as inventoryService from "@/modules/inventory/service";
import { concurrently } from "@/test/concurrency";
import { resetDatabase } from "@/test/db";

beforeEach(resetDatabase);

let sequence = 0;

async function makeVariant(stock: number, price = 500) {
  const label = `cancel${++sequence}`;
  const category = await categoryService.createCategory({
    name: `Cancel ${label}`,
    slug: `cancel-${label}`,
  });
  const product = await productService.createProduct({
    name: `Cancel Product ${label}`,
    slug: `cancel-product-${label}`,
    categoryIds: [category.id],
  });
  const variant = await variantService.createVariant(product.id, {
    sku: `CANCEL-${label}`,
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

async function makePendingOrder(stock = 10, quantity = 2) {
  const variant = await makeVariant(stock);
  const identity = guestIdentity();
  await cartService.addItem(identity, {
    variantId: variant.id,
    quantity,
  });
  const order = await createPendingOrder(identity, validInput());
  return { variant, identity, order };
}

async function readOrder(orderId: string) {
  const [order] = await db.select().from(orders).where(eq(orders.id, orderId));
  return order;
}

async function readPayment(orderId: string) {
  const [payment] = await db
    .select()
    .from(payments)
    .where(eq(payments.order_id, orderId));
  return payment;
}

describe("cancelPendingOrder", () => {
  it("cancels a pending order, restores stock exactly, and records the payment status", async () => {
    for (const paymentStatus of ["failed", "expired"] as const) {
      await resetDatabase();
      const { variant, order } = await makePendingOrder(10, 3);
      expect((await inventoryService.getStock(variant.id)).quantity).toBe(7);

      const cancelled = await cancelPendingOrder(order.orderId, paymentStatus);

      expect(cancelled).toBe(true);
      expect((await readOrder(order.orderId)).status).toBe("cancelled");
      expect((await inventoryService.getStock(variant.id)).quantity).toBe(10);
      expect((await readPayment(order.orderId)).status).toBe(paymentStatus);
    }
  });

  it("returns false on a second cancel and never restores stock twice", async () => {
    const { variant, order } = await makePendingOrder(10, 2);

    expect(await cancelPendingOrder(order.orderId, "failed")).toBe(true);
    expect(await cancelPendingOrder(order.orderId, "failed")).toBe(false);

    expect((await inventoryService.getStock(variant.id)).quantity).toBe(10);
    expect((await readOrder(order.orderId)).status).toBe("cancelled");
  });

  it("leaves a paid order untouched and returns false", async () => {
    const { variant, order } = await makePendingOrder(10, 2);
    await db
      .update(orders)
      .set({ status: "paid" })
      .where(eq(orders.id, order.orderId));

    const cancelled = await cancelPendingOrder(order.orderId, "failed");

    expect(cancelled).toBe(false);
    expect((await readOrder(order.orderId)).status).toBe("paid");
    expect((await inventoryService.getStock(variant.id)).quantity).toBe(8);
    expect((await readPayment(order.orderId)).status).toBe("pending");
  });

  it("returns false for an unknown order id", async () => {
    expect(await cancelPendingOrder(crypto.randomUUID(), "failed")).toBe(false);
  });

  it("lets exactly one of five simultaneous cancels win and restores stock once", async () => {
    const { variant, order } = await makePendingOrder(10, 3);
    expect((await inventoryService.getStock(variant.id)).quantity).toBe(7);

    const results = await concurrently(
      Array.from({ length: 5 }, () => () =>
        cancelPendingOrder(order.orderId, "failed"),
      ),
    );

    expect(results.every((result) => result.status === "fulfilled")).toBe(true);
    const outcomes = results.map((result) =>
      result.status === "fulfilled" ? result.value : "rejected",
    );
    expect(outcomes.filter((outcome) => outcome === true)).toHaveLength(1);
    expect(outcomes.filter((outcome) => outcome === false)).toHaveLength(4);

    expect((await inventoryService.getStock(variant.id)).quantity).toBe(10);
    expect((await readOrder(order.orderId)).status).toBe("cancelled");
    expect((await readPayment(order.orderId)).status).toBe("failed");
    expect(await db.select().from(orders)).toHaveLength(1);
  });

  it("does not overwrite a payment that already succeeded", async () => {
    const { variant, order } = await makePendingOrder(10, 2);
    await db
      .update(payments)
      .set({ status: "succeeded" })
      .where(eq(payments.order_id, order.orderId));

    const cancelled = await cancelPendingOrder(order.orderId, "failed");

    expect(cancelled).toBe(true);
    expect((await readOrder(order.orderId)).status).toBe("cancelled");
    expect((await inventoryService.getStock(variant.id)).quantity).toBe(10);
    expect((await readPayment(order.orderId)).status).toBe("succeeded");
    expect(await db.select().from(cartItems)).toHaveLength(1);
  });
});
