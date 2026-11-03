import { beforeEach, describe, expect, it, vi } from "vitest";

const { getSession } = vi.hoisted(() => ({ getSession: vi.fn() }));
const { createCheckoutSessionMock } = vi.hoisted(() => ({
  createCheckoutSessionMock: vi.fn(),
}));

vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
}));

vi.mock("@/lib/auth", () => ({
  auth: { api: { getSession } },
}));

vi.mock("@/modules/payments/services/payment-service", () => ({
  createCheckoutSession: createCheckoutSessionMock,
}));

import { POST } from "@/app/api/checkout/route";
import { db } from "@/lib/db/client";
import { carts, orders, payments, users } from "@/lib/db/schema";
import * as categoryService from "@/modules/catalog/services/category-service";
import * as productService from "@/modules/catalog/services/product-service";
import * as variantService from "@/modules/catalog/services/variant-service";
import {
  GUEST_CART_COOKIE_NAME,
  generateGuestToken,
} from "@/modules/cart/guest-token";
import * as cartService from "@/modules/cart/services/cart-service";
import { createPendingOrder } from "@/modules/checkout/services/checkout-service";
import type { CheckoutInput } from "@/modules/checkout/validation";
import * as inventoryService from "@/modules/inventory/service";
import { resetDatabase } from "@/test/db";

const CHECKOUT_URL = "http://test/api/checkout";
const SESSION = {
  sessionId: "cs_test_api",
  url: "https://checkout.stripe.test/api",
};

beforeEach(async () => {
  getSession.mockReset();
  getSession.mockResolvedValue(null);
  createCheckoutSessionMock.mockReset();
  await resetDatabase();
});

let sequence = 0;

async function makeUser() {
  const [user] = await db
    .insert(users)
    .values({
      name: "Checkout API User",
      email: `checkout-api-${++sequence}@example.com`,
    })
    .returning();
  return user;
}

async function makeVariant(stock: number, price = 500) {
  const label = `api${++sequence}`;
  const category = await categoryService.createCategory({
    name: `API ${label}`,
    slug: `api-${label}`,
  });
  const product = await productService.createProduct({
    name: `API Product ${label}`,
    slug: `api-product-${label}`,
    categoryIds: [category.id],
  });
  const variant = await variantService.createVariant(product.id, {
    sku: `API-${label}`,
    price,
  });
  await productService.publishProduct(product.id);
  await inventoryService.setQuantity(variant.id, stock);
  return variant;
}

function validBody(): CheckoutInput {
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

async function makeGuestCart(variantId: string, quantity = 1) {
  const { token, tokenHash } = generateGuestToken();
  await cartService.addItem(
    { userId: null, guestTokenHash: tokenHash },
    { variantId, quantity },
  );
  return { token, tokenHash };
}

function cookieHeader(token: string): string {
  return `${GUEST_CART_COOKIE_NAME}=${token}`;
}

function checkoutRequest(body: unknown, cookie?: string): Request {
  return new Request(CHECKOUT_URL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(cookie !== undefined ? { cookie } : {}),
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

async function readOrders() {
  return db.select().from(orders);
}

describe("POST /api/checkout — success", () => {
  it("checks out a guest cart with no Set-Cookie and a no-store response", async () => {
    createCheckoutSessionMock.mockResolvedValue(SESSION);
    const variant = await makeVariant(10);
    const { token } = await makeGuestCart(variant.id, 2);

    const response = await POST(
      checkoutRequest(validBody(), cookieHeader(token)),
      undefined,
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(response.headers.get("cache-control")).toBe("no-store");

    const body = await response.json();
    expect(Object.keys(body).sort()).toEqual(["orderNumber", "redirectUrl"]);
    expect(body.redirectUrl).toBe(SESSION.url);

    const [order] = await readOrders();
    expect(body.orderNumber).toBe(order.order_number);
    expect(order.status).toBe("pending");
    if (order.access_token === null) {
      throw new Error("Expected a guest order access token.");
    }
    expect(JSON.stringify(body)).not.toContain("access_token");
    expect(JSON.stringify(body)).not.toContain(order.access_token);
    expect((await inventoryService.getStock(variant.id)).quantity).toBe(8);
  });

  it("checks out a signed-in cart and clears a stale guest cookie", async () => {
    createCheckoutSessionMock.mockResolvedValue(SESSION);
    const user = await makeUser();
    const variant = await makeVariant(5);
    const { token } = await makeGuestCart(variant.id, 1);

    getSession.mockResolvedValue({
      user: { id: user.id, role: "customer" },
      session: {},
    });

    const response = await POST(
      checkoutRequest(validBody(), cookieHeader(token)),
      undefined,
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");

    const setCookie = response.headers.get("set-cookie");
    expect(setCookie).not.toBeNull();
    expect(setCookie).toContain("Max-Age=0");

    const [order] = await readOrders();
    expect(order.user_id).toBe(user.id);
    expect(order.access_token).toBeNull();

    const cartRows = await db.select().from(carts);
    expect(cartRows).toHaveLength(1);
    expect(cartRows[0].user_id).toBe(user.id);
  });
});

describe("POST /api/checkout — rejections", () => {
  it("returns 400 for invalid bodies without creating an order or a cookie", async () => {
    const cases: Array<{ label: string; body: unknown }> = [
      { label: "bad email", body: { ...validBody(), email: "not-an-email" } },
      {
        label: "country USA",
        body: {
          ...validBody(),
          shipping: { ...validBody().shipping, country: "USA" },
        },
      },
      { label: "non-JSON", body: "not json" },
    ];

    for (const testCase of cases) {
      const response = await POST(checkoutRequest(testCase.body), undefined);

      expect(response.status, testCase.label).toBe(400);
      expect((await response.json()).error.code, testCase.label).toBe(
        "BAD_REQUEST",
      );
      expect(response.headers.get("set-cookie"), testCase.label).toBeNull();
    }

    expect(await readOrders()).toHaveLength(0);
    expect(createCheckoutSessionMock).not.toHaveBeenCalled();
  });

  it("returns 422 for an empty cart and for a valid cookie with no cart", async () => {
    const empty = generateGuestToken();
    await db.insert(carts).values({ token_hash: empty.tokenHash });

    const emptyCart = await POST(
      checkoutRequest(validBody(), cookieHeader(empty.token)),
      undefined,
    );
    expect(emptyCart.status).toBe(422);
    expect((await emptyCart.json()).error.code).toBe("INVARIANT_VIOLATION");

    const missing = generateGuestToken();
    const missingCart = await POST(
      checkoutRequest(validBody(), cookieHeader(missing.token)),
      undefined,
    );
    expect(missingCart.status).toBe(422);
    expect((await missingCart.json()).error.code).toBe("INVARIANT_VIOLATION");

    expect(await readOrders()).toHaveLength(0);
    expect(createCheckoutSessionMock).not.toHaveBeenCalled();
  });

  it("returns 400 without an identity and creates nothing", async () => {
    const response = await POST(checkoutRequest(validBody()), undefined);

    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe("BAD_REQUEST");
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(await readOrders()).toHaveLength(0);
  });

  it("returns 409 when the cart already has a pending order", async () => {
    const variant = await makeVariant(5);
    const { token, tokenHash } = await makeGuestCart(variant.id, 1);
    await createPendingOrder(
      { userId: null, guestTokenHash: tokenHash },
      validBody(),
    );

    const response = await POST(
      checkoutRequest(validBody(), cookieHeader(token)),
      undefined,
    );

    expect(response.status).toBe(409);
    expect((await response.json()).error.code).toBe("CONFLICT");
    expect(createCheckoutSessionMock).not.toHaveBeenCalled();
    expect(await readOrders()).toHaveLength(1);
  });

  it("returns a generic 502, cancels the order, and restores stock on provider failure", async () => {
    createCheckoutSessionMock.mockRejectedValue(
      new Error("provider-internal-detail sk_test_leaked"),
    );
    const variant = await makeVariant(10);
    const { token } = await makeGuestCart(variant.id, 3);

    const response = await POST(
      checkoutRequest(validBody(), cookieHeader(token)),
      undefined,
    );

    expect(response.status).toBe(502);
    const body = await response.json();
    expect(body.error).toMatchObject({
      code: "PAYMENT_PROVIDER_ERROR",
      message: "Payment provider error.",
    });

    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain("provider-internal-detail");
    expect(serialized).not.toContain("sk_test_leaked");
    expect(serialized).not.toContain("access_token");

    const [order] = await readOrders();
    expect(order.status).toBe("cancelled");
    const [payment] = await db.select().from(payments);
    expect(payment.status).toBe("failed");
    expect((await inventoryService.getStock(variant.id)).quantity).toBe(10);
  });
});
