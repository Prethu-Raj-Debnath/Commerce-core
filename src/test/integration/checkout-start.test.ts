import { beforeEach, describe, expect, it, vi } from "vitest";

const { createCheckoutSessionMock } = vi.hoisted(() => ({
  createCheckoutSessionMock: vi.fn(),
}));

vi.mock("@/modules/payments/services/payment-service", () => ({
  createCheckoutSession: createCheckoutSessionMock,
}));

import { ConflictError, InvariantError, PaymentProviderError } from "@/lib/api/errors";
import { db } from "@/lib/db/client";
import {
  cartItems,
  orders,
  payments,
  users,
} from "@/lib/db/schema";
import * as categoryService from "@/modules/catalog/services/category-service";
import * as productService from "@/modules/catalog/services/product-service";
import * as variantService from "@/modules/catalog/services/variant-service";
import { generateGuestToken } from "@/modules/cart/guest-token";
import * as cartService from "@/modules/cart/services/cart-service";
import type { CartIdentity } from "@/modules/cart/services/cart-service";
import {
  createPendingOrder,
  startCheckout,
} from "@/modules/checkout/services/checkout-service";
import type { CheckoutInput } from "@/modules/checkout/validation";
import * as inventoryService from "@/modules/inventory/service";
import * as paymentRecordService from "@/modules/payments/services/payment-record-service";
import { resetDatabase } from "@/test/db";

const SESSION = {
  sessionId: "cs_test_start",
  url: "https://checkout.stripe.test/start",
};

beforeEach(async () => {
  createCheckoutSessionMock.mockReset();
  await resetDatabase();
});

let sequence = 0;

async function makeUser() {
  const [user] = await db
    .insert(users)
    .values({
      name: "Checkout Start User",
      email: `checkout-start-${++sequence}@example.com`,
    })
    .returning();
  return user;
}

async function makeVariant(stock: number, price = 500) {
  const label = `start${++sequence}`;
  const category = await categoryService.createCategory({
    name: `Start ${label}`,
    slug: `start-${label}`,
  });
  const product = await productService.createProduct({
    name: `Start Product ${label}`,
    slug: `start-product-${label}`,
    categoryIds: [category.id],
  });
  const variant = await variantService.createVariant(product.id, {
    sku: `START-${label}`,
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

async function captureFailure(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => null,
    (error: unknown) => error,
  );
}

async function readOrders() {
  return db.select().from(orders);
}

async function readPayments() {
  return db.select().from(payments);
}

describe("startCheckout — success", () => {
  it("creates the pending order, reserves stock, saves the session id, and returns only the redirect", async () => {
    createCheckoutSessionMock.mockResolvedValue(SESSION);
    const variant = await makeVariant(10);
    const identity = guestIdentity();
    await cartService.addItem(identity, {
      variantId: variant.id,
      quantity: 2,
    });

    const result = await startCheckout(identity, validInput());

    expect(Object.keys(result).sort()).toEqual(["orderNumber", "redirectUrl"]);
    expect(result.redirectUrl).toBe(SESSION.url);

    const [order] = await readOrders();
    expect(order.order_number).toBe(result.orderNumber);
    expect(order.status).toBe("pending");
    if (order.access_token === null) {
      throw new Error("Expected a guest order access token.");
    }
    expect(JSON.stringify(result)).not.toContain(order.access_token);
    expect(JSON.stringify(result)).not.toContain(SESSION.sessionId);

    expect((await inventoryService.getStock(variant.id)).quantity).toBe(8);

    const [payment] = await readPayments();
    expect(payment.order_id).toBe(order.id);
    expect(payment.provider_session_id).toBe(SESSION.sessionId);

    const cartLines = await db.select().from(cartItems);
    expect(cartLines).toHaveLength(1);
    expect(cartLines[0].variant_id).toBe(variant.id);
    expect(cartLines[0].quantity).toBe(2);
  });

  it("passes the order's access token to the provider for a guest", async () => {
    createCheckoutSessionMock.mockResolvedValue(SESSION);
    const variant = await makeVariant(5);
    const identity = guestIdentity();
    await cartService.addItem(identity, {
      variantId: variant.id,
      quantity: 1,
    });

    await startCheckout(identity, validInput());

    const [order] = await readOrders();
    expect(order.access_token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(createCheckoutSessionMock).toHaveBeenCalledWith(
      expect.objectContaining({
        orderId: order.id,
        orderNumber: order.order_number,
        email: "buyer@example.com",
        total: 1000,
        currency: "USD",
        guestAccessToken: order.access_token,
      }),
    );
  });

  it("passes a null access token to the provider for a signed-in customer", async () => {
    createCheckoutSessionMock.mockResolvedValue(SESSION);
    const user = await makeUser();
    const variant = await makeVariant(5);
    const identity = { userId: user.id, guestTokenHash: null };
    await cartService.addItem(identity, {
      variantId: variant.id,
      quantity: 1,
    });

    await startCheckout(identity, validInput());

    expect(createCheckoutSessionMock).toHaveBeenCalledWith(
      expect.objectContaining({ guestAccessToken: null }),
    );
  });
});

describe("startCheckout — provider failure compensation", () => {
  it("cancels the order, restores stock, records a failed payment, and allows a retry", async () => {
    createCheckoutSessionMock.mockRejectedValue(new Error("provider down"));
    const variant = await makeVariant(10);
    const identity = guestIdentity();
    await cartService.addItem(identity, {
      variantId: variant.id,
      quantity: 3,
    });

    const failure = await captureFailure(startCheckout(identity, validInput()));

    expect(failure).toBeInstanceOf(PaymentProviderError);
    expect(failure).toMatchObject({ message: "Payment provider error." });

    const [failedOrder] = await readOrders();
    expect(failedOrder.status).toBe("cancelled");
    expect((await inventoryService.getStock(variant.id)).quantity).toBe(10);
    const [failedPayment] = await readPayments();
    expect(failedPayment.status).toBe("failed");
    expect(failedPayment.provider_session_id).toBeNull();

    const cartLines = await db.select().from(cartItems);
    expect(cartLines).toHaveLength(1);
    expect(cartLines[0].quantity).toBe(3);

    createCheckoutSessionMock.mockResolvedValue(SESSION);
    const retry = await startCheckout(identity, validInput());

    expect(retry.redirectUrl).toBe(SESSION.url);
    const allOrders = await readOrders();
    expect(allOrders).toHaveLength(2);
    expect(allOrders.filter((order) => order.status === "pending")).toHaveLength(
      1,
    );
    expect((await inventoryService.getStock(variant.id)).quantity).toBe(7);
  });

  it("compensates the same way when the provider returns no session url", async () => {
    createCheckoutSessionMock.mockRejectedValue(new PaymentProviderError());
    const variant = await makeVariant(10);
    const identity = guestIdentity();
    await cartService.addItem(identity, {
      variantId: variant.id,
      quantity: 2,
    });

    const failure = await captureFailure(startCheckout(identity, validInput()));

    expect(failure).toBeInstanceOf(PaymentProviderError);
    const [order] = await readOrders();
    expect(order.status).toBe("cancelled");
    expect((await inventoryService.getStock(variant.id)).quantity).toBe(10);
    const [payment] = await readPayments();
    expect(payment.status).toBe("failed");
  });

  it("returns success even when persisting the provider session id fails", async () => {
    createCheckoutSessionMock.mockResolvedValue(SESSION);
    const spy = vi
      .spyOn(paymentRecordService, "setProviderSessionId")
      .mockRejectedValue(new Error("database write failed"));
    const variant = await makeVariant(5);
    const identity = guestIdentity();
    await cartService.addItem(identity, {
      variantId: variant.id,
      quantity: 1,
    });

    try {
      const result = await startCheckout(identity, validInput());

      expect(result.redirectUrl).toBe(SESSION.url);
      const [order] = await readOrders();
      expect(order.status).toBe("pending");
      const [payment] = await readPayments();
      expect(payment.provider_session_id).toBeNull();
      expect(spy).toHaveBeenCalledTimes(1);
    } finally {
      spy.mockRestore();
    }
  });
});

describe("startCheckout — T1 guards", () => {
  it("raises ConflictError and never calls the provider when the cart has a pending order", async () => {
    const variant = await makeVariant(5);
    const identity = guestIdentity();
    await cartService.addItem(identity, {
      variantId: variant.id,
      quantity: 1,
    });
    await createPendingOrder(identity, validInput());

    const failure = await captureFailure(startCheckout(identity, validInput()));

    expect(failure).toBeInstanceOf(ConflictError);
    expect(createCheckoutSessionMock).not.toHaveBeenCalled();
    expect(await readOrders()).toHaveLength(1);
    expect((await inventoryService.getStock(variant.id)).quantity).toBe(4);
  });

  it("raises InvariantError, creates no order, and never calls the provider when stock is short", async () => {
    const variant = await makeVariant(1);
    const identity = guestIdentity();
    await cartService.addItem(identity, {
      variantId: variant.id,
      quantity: 2,
    });

    const failure = await captureFailure(startCheckout(identity, validInput()));

    expect(failure).toBeInstanceOf(InvariantError);
    expect(createCheckoutSessionMock).not.toHaveBeenCalled();
    expect(await readOrders()).toHaveLength(0);
    expect((await inventoryService.getStock(variant.id)).quantity).toBe(1);
  });
});
