import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { createCheckoutSessionMock, expireCheckoutSessionMock } = vi.hoisted(
  () => ({
    createCheckoutSessionMock: vi.fn(),
    expireCheckoutSessionMock: vi.fn(),
  }),
);
const { getSession } = vi.hoisted(() => ({ getSession: vi.fn() }));

vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
}));

vi.mock("@/lib/auth", () => ({
  auth: { api: { getSession } },
}));

vi.mock("@/modules/payments/services/payment-service", () => ({
  createCheckoutSession: createCheckoutSessionMock,
  expireCheckoutSession: expireCheckoutSessionMock,
}));

import { POST } from "@/app/api/checkout/route";
import { ConflictError, PaymentProviderError } from "@/lib/api/errors";
import { db } from "@/lib/db/client";
import { cartItems, orders, payments } from "@/lib/db/schema";
import * as categoryService from "@/modules/catalog/services/category-service";
import * as productService from "@/modules/catalog/services/product-service";
import * as variantService from "@/modules/catalog/services/variant-service";
import {
  GUEST_CART_COOKIE_NAME,
  generateGuestToken,
} from "@/modules/cart/guest-token";
import * as cartService from "@/modules/cart/services/cart-service";
import type { CartIdentity } from "@/modules/cart/services/cart-service";
import {
  createPendingOrder,
  startCheckout,
} from "@/modules/checkout/services/checkout-service";
import type { CheckoutInput } from "@/modules/checkout/validation";
import * as inventoryService from "@/modules/inventory/service";
import { CHECKOUT_SESSION_TTL_MINUTES } from "@/modules/payments/config";
import * as paymentRecordService from "@/modules/payments/services/payment-record-service";
import {
  concurrently,
  firstRejection,
  fulfilledCount,
} from "@/test/concurrency";
import { resetDatabase } from "@/test/db";

const SESSION = {
  sessionId: "cs_test_new",
  url: "https://checkout.stripe.test/supersede",
};
const OLD_SESSION_ID = "cs_test_old";

const SESSION_TTL_SECONDS = CHECKOUT_SESSION_TTL_MINUTES * 60 + 300;

beforeEach(async () => {
  getSession.mockReset();
  getSession.mockResolvedValue(null);
  createCheckoutSessionMock.mockReset();
  expireCheckoutSessionMock.mockReset();
  await resetDatabase();
});

let sequence = 0;

async function makeVariant(stock: number, price = 500) {
  const label = `supersede${++sequence}`;
  const category = await categoryService.createCategory({
    name: `Supersede ${label}`,
    slug: `supersede-${label}`,
  });
  const product = await productService.createProduct({
    name: `Supersede Product ${label}`,
    slug: `supersede-product-${label}`,
    categoryIds: [category.id],
  });
  const variant = await variantService.createVariant(product.id, {
    sku: `SUPERSEDE-${label}`,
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

async function makeGuestCart(stock = 10, quantity = 2) {
  const variant = await makeVariant(stock);
  const { token, tokenHash } = generateGuestToken();
  const identity: CartIdentity = { userId: null, guestTokenHash: tokenHash };
  await cartService.addItem(identity, {
    variantId: variant.id,
    quantity,
  });
  return { variant, identity, token };
}

async function setOrderAgeSeconds(orderId: string, ageSeconds: number) {
  await db
    .update(orders)
    .set({ created_at: new Date(Date.now() - ageSeconds * 1000) })
    .where(eq(orders.id, orderId));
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

async function captureFailure(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => null,
    (error: unknown) => error,
  );
}

function cookieHeader(token: string): string {
  return `${GUEST_CART_COOKIE_NAME}=${token}`;
}

function checkoutRequest(body: unknown, cookie: string): Request {
  return new Request("http://test/api/checkout", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      cookie,
    },
    body: JSON.stringify(body),
  });
}

describe("startCheckout — supersede with a provider session id", () => {
  it("expires the old session, cancels the old order, and creates exactly one new order", async () => {
    createCheckoutSessionMock.mockResolvedValue(SESSION);
    expireCheckoutSessionMock.mockResolvedValue("expired");
    const { variant, identity, order } = await makePendingOrder(10, 2);
    await paymentRecordService.setProviderSessionId(
      db,
      order.orderId,
      OLD_SESSION_ID,
    );
    expect((await inventoryService.getStock(variant.id)).quantity).toBe(8);

    const result = await startCheckout(identity, validInput());

    expect(result.redirectUrl).toBe(SESSION.url);
    expect(expireCheckoutSessionMock).toHaveBeenCalledTimes(1);
    expect(expireCheckoutSessionMock).toHaveBeenCalledWith(OLD_SESSION_ID);
    expect(createCheckoutSessionMock).toHaveBeenCalledTimes(1);

    expect((await readOrder(order.orderId)).status).toBe("cancelled");
    expect((await readPayment(order.orderId)).status).toBe("expired");

    const allOrders = await db.select().from(orders);
    expect(allOrders).toHaveLength(2);
    const newOrder = allOrders.find((row) => row.id !== order.orderId);
    if (!newOrder) {
      throw new Error("Expected a new order.");
    }
    expect(newOrder.status).toBe("pending");
    expect(newOrder.order_number).toBe(result.orderNumber);

    // Old reservation released, exactly the new order's 2 units held.
    expect((await inventoryService.getStock(variant.id)).quantity).toBe(8);

    const cartLines = await db.select().from(cartItems);
    expect(cartLines).toHaveLength(1);
    expect(cartLines[0].variant_id).toBe(variant.id);
    expect(cartLines[0].quantity).toBe(2);
  });

  it("throws ConflictError and changes nothing when the session already completed", async () => {
    expireCheckoutSessionMock.mockResolvedValue("completed");
    const { variant, identity, order } = await makePendingOrder(10, 2);
    await paymentRecordService.setProviderSessionId(
      db,
      order.orderId,
      OLD_SESSION_ID,
    );

    const failure = await captureFailure(startCheckout(identity, validInput()));

    expect(failure).toBeInstanceOf(ConflictError);
    expect(failure).toMatchObject({ message: "Payment in progress." });
    expect((await readOrder(order.orderId)).status).toBe("pending");
    expect((await readPayment(order.orderId)).status).toBe("pending");
    expect((await inventoryService.getStock(variant.id)).quantity).toBe(8);
    expect(await db.select().from(orders)).toHaveLength(1);
    expect(createCheckoutSessionMock).not.toHaveBeenCalled();
  });

  it("throws ConflictError and changes nothing when the expire call fails", async () => {
    expireCheckoutSessionMock.mockRejectedValue(new PaymentProviderError());
    const { variant, identity, order } = await makePendingOrder(10, 2);
    await paymentRecordService.setProviderSessionId(
      db,
      order.orderId,
      OLD_SESSION_ID,
    );

    const failure = await captureFailure(startCheckout(identity, validInput()));

    expect(failure).toBeInstanceOf(ConflictError);
    expect((await readOrder(order.orderId)).status).toBe("pending");
    expect((await readPayment(order.orderId)).status).toBe("pending");
    expect((await inventoryService.getStock(variant.id)).quantity).toBe(8);
    expect(await db.select().from(orders)).toHaveLength(1);
    expect(createCheckoutSessionMock).not.toHaveBeenCalled();
  });

  it("throws ConflictError and leaves the paid order untouched when it becomes paid during expiry", async () => {
    const { variant, identity, order } = await makePendingOrder(10, 2);
    await paymentRecordService.setProviderSessionId(
      db,
      order.orderId,
      OLD_SESSION_ID,
    );
    expireCheckoutSessionMock.mockImplementation(async () => {
      await db
        .update(orders)
        .set({ status: "paid" })
        .where(eq(orders.id, order.orderId));
      return "expired";
    });

    const failure = await captureFailure(startCheckout(identity, validInput()));

    expect(failure).toBeInstanceOf(ConflictError);
    expect((await readOrder(order.orderId)).status).toBe("paid");
    expect((await inventoryService.getStock(variant.id)).quantity).toBe(8);
    expect(await db.select().from(orders)).toHaveLength(1);
    expect(createCheckoutSessionMock).not.toHaveBeenCalled();
  });

  it("proceeds when another request already cancelled the order, restoring stock only once", async () => {
    createCheckoutSessionMock.mockResolvedValue(SESSION);
    const { variant, identity, order } = await makePendingOrder(10, 2);
    await paymentRecordService.setProviderSessionId(
      db,
      order.orderId,
      OLD_SESSION_ID,
    );
    expireCheckoutSessionMock.mockImplementation(async () => {
      await db
        .update(orders)
        .set({ status: "cancelled" })
        .where(eq(orders.id, order.orderId));
      return "expired";
    });

    const result = await startCheckout(identity, validInput());

    expect(result.redirectUrl).toBe(SESSION.url);
    expect((await readOrder(order.orderId)).status).toBe("cancelled");

    const allOrders = await db.select().from(orders);
    expect(allOrders).toHaveLength(2);
    expect(
      allOrders.filter((row) => row.status === "pending"),
    ).toHaveLength(1);

    // 8 (old reservation still held) - 2 (new order) = 6, never 8 or 10.
    expect((await inventoryService.getStock(variant.id)).quantity).toBe(6);
    expect(createCheckoutSessionMock).toHaveBeenCalledTimes(1);
  });

  it("never leaves the superseded payment in a status other than expired", async () => {
    createCheckoutSessionMock.mockResolvedValue(SESSION);
    expireCheckoutSessionMock.mockResolvedValue("expired");
    const { identity, order } = await makePendingOrder(10, 2);
    await paymentRecordService.setProviderSessionId(
      db,
      order.orderId,
      OLD_SESSION_ID,
    );

    await startCheckout(identity, validInput());

    const oldPayment = await readPayment(order.orderId);
    expect(oldPayment.status).toBe("expired");
    expect(oldPayment.provider_session_id).toBe(OLD_SESSION_ID);
    expect((await readOrder(order.orderId)).status).toBe("cancelled");

    const allPayments = await db.select().from(payments);
    expect(allPayments).toHaveLength(2);
    const newPayment = allPayments.find(
      (row) => row.order_id !== order.orderId,
    );
    expect(newPayment?.status).toBe("pending");
  });
});

describe("startCheckout — supersede without a provider session id", () => {
  it("refuses to reclaim an order whose age is below the TTL grace", async () => {
    const { variant, identity, order } = await makePendingOrder(10, 2);
    await setOrderAgeSeconds(order.orderId, 10 * 60);
    expect(10 * 60).toBeLessThan(SESSION_TTL_SECONDS);

    const failure = await captureFailure(startCheckout(identity, validInput()));

    expect(failure).toBeInstanceOf(ConflictError);
    expect(failure).toMatchObject({ message: "Payment in progress." });
    expect((await readOrder(order.orderId)).status).toBe("pending");
    expect((await inventoryService.getStock(variant.id)).quantity).toBe(8);
    expect(await db.select().from(orders)).toHaveLength(1);
    expect(expireCheckoutSessionMock).not.toHaveBeenCalled();
    expect(createCheckoutSessionMock).not.toHaveBeenCalled();
  });

  it("reclaims an order older than the TTL grace and creates the new one", async () => {
    createCheckoutSessionMock.mockResolvedValue(SESSION);
    const { variant, identity, order } = await makePendingOrder(10, 2);
    await setOrderAgeSeconds(order.orderId, 40 * 60);
    expect(40 * 60).toBeGreaterThan(SESSION_TTL_SECONDS);

    const result = await startCheckout(identity, validInput());

    expect(result.redirectUrl).toBe(SESSION.url);
    expect(expireCheckoutSessionMock).not.toHaveBeenCalled();
    expect((await readOrder(order.orderId)).status).toBe("cancelled");
    expect((await readPayment(order.orderId)).status).toBe("expired");

    const allOrders = await db.select().from(orders);
    expect(allOrders).toHaveLength(2);
    expect(
      allOrders.filter((row) => row.status === "pending"),
    ).toHaveLength(1);
    expect((await inventoryService.getStock(variant.id)).quantity).toBe(8);
  });
});

describe("startCheckout — no supersede", () => {
  it("never expires a session when there is no pending order", async () => {
    createCheckoutSessionMock.mockResolvedValue(SESSION);
    const { variant, identity } = await makeGuestCart(10, 2);

    const result = await startCheckout(identity, validInput());

    expect(result.redirectUrl).toBe(SESSION.url);
    expect(expireCheckoutSessionMock).not.toHaveBeenCalled();
    expect(createCheckoutSessionMock).toHaveBeenCalledTimes(1);
    expect((await inventoryService.getStock(variant.id)).quantity).toBe(8);
  });

  it("never expires a session for a previously cancelled or paid order", async () => {
    for (const status of ["cancelled", "paid"] as const) {
      await resetDatabase();
      createCheckoutSessionMock.mockResolvedValue(SESSION);
      const { identity, order } = await makePendingOrder(10, 2);
      await paymentRecordService.setProviderSessionId(
        db,
        order.orderId,
        OLD_SESSION_ID,
      );
      await db
        .update(orders)
        .set({ status })
        .where(eq(orders.id, order.orderId));

      await startCheckout(identity, validInput());

      expect(expireCheckoutSessionMock).not.toHaveBeenCalled();
      expect((await readOrder(order.orderId)).status).toBe(status);
      expect(
        (await db.select().from(orders)).filter(
          (row) => row.status === "pending",
        ),
      ).toHaveLength(1);
    }
  });
});

describe("POST /api/checkout — supersede", () => {
  it("returns 200 with a new redirect URL when the old session expired", async () => {
    createCheckoutSessionMock.mockResolvedValue(SESSION);
    expireCheckoutSessionMock.mockResolvedValue("expired");
    const { identity, token, variant } = await makeGuestCart(10, 2);
    const oldOrder = await createPendingOrder(identity, validInput());
    await paymentRecordService.setProviderSessionId(
      db,
      oldOrder.orderId,
      OLD_SESSION_ID,
    );

    const response = await POST(
      checkoutRequest(validInput(), cookieHeader(token)),
      undefined,
    );

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.redirectUrl).toBe(SESSION.url);
    expect(expireCheckoutSessionMock).toHaveBeenCalledWith(OLD_SESSION_ID);
    expect((await readOrder(oldOrder.orderId)).status).toBe("cancelled");
    expect((await inventoryService.getStock(variant.id)).quantity).toBe(8);
  });

  it("returns 409 when the old session already completed", async () => {
    expireCheckoutSessionMock.mockResolvedValue("completed");
    const { identity, token } = await makeGuestCart(10, 2);
    const oldOrder = await createPendingOrder(identity, validInput());
    await paymentRecordService.setProviderSessionId(
      db,
      oldOrder.orderId,
      OLD_SESSION_ID,
    );

    const response = await POST(
      checkoutRequest(validInput(), cookieHeader(token)),
      undefined,
    );

    expect(response.status).toBe(409);
    expect((await response.json()).error.code).toBe("CONFLICT");
    expect((await readOrder(oldOrder.orderId)).status).toBe("pending");
    expect(createCheckoutSessionMock).not.toHaveBeenCalled();
  });
});

describe("startCheckout — supersede concurrency", () => {
  it("lets exactly one of two simultaneous re-checkouts create the new pending order", async () => {
    createCheckoutSessionMock.mockResolvedValue(SESSION);
    expireCheckoutSessionMock.mockResolvedValue("expired");
    const { variant, identity, order } = await makePendingOrder(10, 2);
    await paymentRecordService.setProviderSessionId(
      db,
      order.orderId,
      OLD_SESSION_ID,
    );

    const results = await concurrently([
      () => startCheckout(identity, validInput()),
      () => startCheckout(identity, validInput()),
    ]);

    expect(fulfilledCount(results)).toBe(1);
    expect(firstRejection(results)).toBeInstanceOf(ConflictError);

    const allOrders = await db.select().from(orders);
    expect(allOrders).toHaveLength(2);
    expect(
      allOrders.filter((row) => row.status === "pending"),
    ).toHaveLength(1);
    expect((await inventoryService.getStock(variant.id)).quantity).toBe(8);

    expect(createCheckoutSessionMock).toHaveBeenCalledTimes(1);
    expect(expireCheckoutSessionMock.mock.calls.length).toBeGreaterThanOrEqual(1);
    expect(expireCheckoutSessionMock.mock.calls.length).toBeLessThanOrEqual(2);
  });
});
