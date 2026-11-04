import Stripe from "stripe";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/modules/notifications/services/email-service", () => ({
  sendOrderConfirmationEmail: vi.fn(async () => ({ sent: false })),
}));

import { POST } from "@/app/api/webhooks/stripe/route";
import { db } from "@/lib/db/client";
import {
  cartItems,
  orders,
  payments,
  stripeEvents,
} from "@/lib/db/schema";
import * as categoryService from "@/modules/catalog/services/category-service";
import * as productService from "@/modules/catalog/services/product-service";
import * as variantService from "@/modules/catalog/services/variant-service";
import { generateGuestToken } from "@/modules/cart/guest-token";
import * as cartService from "@/modules/cart/services/cart-service";
import type { CartIdentity } from "@/modules/cart/services/cart-service";
import { createPendingOrder } from "@/modules/checkout/services/checkout-service";
import type { CheckoutInput } from "@/modules/checkout/validation";
import * as inventoryService from "@/modules/inventory/service";
import { resetDatabase } from "@/test/db";

const SECRET = "whsec_test_stripe_webhook_route";
const WEBHOOK_URL = "http://test/api/webhooks/stripe";

const stripe = new Stripe("sk_test_stripe_webhook_route");

beforeEach(async () => {
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", SECRET);
  await resetDatabase();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

let sequence = 0;

async function makeVariant(stock: number, price = 500) {
  const label = `webhookroute${++sequence}`;
  const category = await categoryService.createCategory({
    name: `Webhook Route ${label}`,
    slug: `webhook-route-${label}`,
  });
  const product = await productService.createProduct({
    name: `Webhook Route Product ${label}`,
    slug: `webhook-route-product-${label}`,
    categoryIds: [category.id],
  });
  const variant = await variantService.createVariant(product.id, {
    sku: `WEBHOOKROUTE-${label}`,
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
  return { variant, order };
}

/**
 * A payload string with deliberate unusual whitespace. Signing these exact
 * bytes proves the route verifies the raw body: any parse-and-reserialize step
 * would change the bytes and fail the signature.
 */
function completedPayload(
  orderId: string,
  total: number,
  eventId = "evt_route_completed",
): string {
  return [
    "{",
    `   "id": ${JSON.stringify(eventId)},`,
    '   "object": "event",',
    '   "type": "checkout.session.completed",',
    '   "api_version": "2026-01-01",',
    '   "created": 1735689600,',
    '   "livemode": false,',
    '   "pending_webhooks": 1,',
    '   "request": null,',
    '   "data": {',
    '      "object": {',
    '         "id": "cs_route_completed",',
    '         "object": "checkout.session",',
    `         "client_reference_id": ${JSON.stringify(orderId)},`,
    `         "metadata": { "orderId": ${JSON.stringify(orderId)}, "orderNumber": "1001" },`,
    '         "payment_intent": "pi_route_completed",',
    '         "payment_status": "paid",',
    `         "amount_total": ${total},`,
    '         "currency": "usd"',
    "      }",
    "   }",
    "}",
  ].join("\r\n");
}

function sign(body: string, secret = SECRET): string {
  return stripe.webhooks.generateTestHeaderString({ payload: body, secret });
}

function webhookRequest(body: string, signature: string | null): Request {
  const headers: Record<string, string> = {
    "content-type": "application/json",
  };
  if (signature !== null) {
    headers["stripe-signature"] = signature;
  }

  return new Request(WEBHOOK_URL, {
    method: "POST",
    headers,
    body,
  });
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

async function readEvents() {
  return db.select().from(stripeEvents);
}

describe("POST /api/webhooks/stripe", () => {
  it("accepts a valid completed event and marks the order paid", async () => {
    const { order } = await makePendingOrder(10, 2);
    const body = completedPayload(order.orderId, order.total);
    const eventId = "evt_route_completed";

    const response = await POST(webhookRequest(body, sign(body)), undefined);

    expect(response.status).toBe(200);
    const responseBody = await response.json();
    expect(responseBody).toEqual({ received: true });
    expect(response.headers.get("cache-control")).toBe("no-store");

    expect((await readOrder(order.orderId)).status).toBe("paid");
    expect((await readPayment(order.orderId)).status).toBe("succeeded");
    expect(await readEvents()).toHaveLength(1);

    // The response never echoes event or order identifiers.
    const serialized = JSON.stringify(responseBody);
    expect(serialized).not.toContain(eventId);
    expect(serialized).not.toContain(order.orderId);
  });

  it("acknowledges a duplicate delivery with 200 and one event row", async () => {
    const { order } = await makePendingOrder(10, 2);
    const body = completedPayload(order.orderId, order.total);
    const signature = sign(body);

    const first = await POST(webhookRequest(body, signature), undefined);
    const second = await POST(webhookRequest(body, signature), undefined);

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(await second.json()).toEqual({ received: true });
    expect(await readEvents()).toHaveLength(1);
    expect((await readOrder(order.orderId)).status).toBe("paid");
  });

  it("verifies the raw body, so unusual whitespace still validates", async () => {
    const { order } = await makePendingOrder(10, 2);
    const body = completedPayload(order.orderId, order.total);
    expect(body).toContain("\r\n");

    const response = await POST(webhookRequest(body, sign(body)), undefined);

    expect(response.status).toBe(200);
    expect((await readOrder(order.orderId)).status).toBe("paid");
  });

  it("returns 400 and writes nothing for an invalid signature", async () => {
    const { order } = await makePendingOrder(10, 2);
    const body = completedPayload(order.orderId, order.total);

    const response = await POST(
      webhookRequest(body, `t=${Math.floor(Date.now() / 1000)},v1=deadbeef`),
      undefined,
    );

    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe("BAD_REQUEST");
    expect((await readOrder(order.orderId)).status).toBe("pending");
    expect((await readPayment(order.orderId)).status).toBe("pending");
    expect(await readEvents()).toHaveLength(0);
    expect(await db.select().from(cartItems)).toHaveLength(1);
  });

  it("returns 400 when the signature header is missing", async () => {
    const { order } = await makePendingOrder(10, 2);
    const body = completedPayload(order.orderId, order.total);

    const response = await POST(webhookRequest(body, null), undefined);

    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe("BAD_REQUEST");
    expect(await readEvents()).toHaveLength(0);
    expect((await readOrder(order.orderId)).status).toBe("pending");
  });

  it("returns 400 when the body is tampered with after signing", async () => {
    const { order } = await makePendingOrder(10, 2);
    const body = completedPayload(order.orderId, order.total);
    const signature = sign(body);

    const response = await POST(
      webhookRequest(`${body} `, signature),
      undefined,
    );

    expect(response.status).toBe(400);
    expect(await readEvents()).toHaveLength(0);
    expect((await readOrder(order.orderId)).status).toBe("pending");
  });

  it("returns 200 for an event whose order is unknown and changes nothing", async () => {
    const { order } = await makePendingOrder(10, 2);
    const unknownOrderId = crypto.randomUUID();
    const body = completedPayload(unknownOrderId, order.total);

    const response = await POST(webhookRequest(body, sign(body)), undefined);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ received: true });
    expect(await readEvents()).toHaveLength(1);
    expect((await readOrder(order.orderId)).status).toBe("pending");
    expect((await readPayment(order.orderId)).status).toBe("pending");
    expect(await db.select().from(cartItems)).toHaveLength(1);
  });
});
