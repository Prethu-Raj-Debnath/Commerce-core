import Stripe from "stripe";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { OrderConfirmationData } from "@/modules/notifications/templates/order-confirmation";

const { sendOrderConfirmationEmailMock } = vi.hoisted(() => ({
  sendOrderConfirmationEmailMock: vi.fn<
    (data: OrderConfirmationData) => Promise<{ sent: boolean; reason?: string }>
  >(),
}));

vi.mock("@/modules/notifications/services/email-service", () => ({
  sendOrderConfirmationEmail: sendOrderConfirmationEmailMock,
}));

// Stripe is never called over the network: the only provider call in this
// flow is signature verification, which stays real. The session-creation
// boundary is mocked exactly like the existing Checkout tests.
vi.mock("@/modules/payments/services/payment-service", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("@/modules/payments/services/payment-service")
    >();
  return { ...actual, createCheckoutSession: vi.fn() };
});

import { POST } from "@/app/api/webhooks/stripe/route";
import { siteConfig } from "@/lib/config/site";
import { db } from "@/lib/db/client";
import { orders, users } from "@/lib/db/schema";
import { formatPrice } from "@/lib/utils";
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

const SECRET = "whsec_test_order_confirmation_email";
const WEBHOOK_URL = "http://test/api/webhooks/stripe";

const stripe = new Stripe("sk_test_order_confirmation_email");

beforeEach(async () => {
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", SECRET);
  sendOrderConfirmationEmailMock.mockReset();
  sendOrderConfirmationEmailMock.mockResolvedValue({ sent: true });
  await resetDatabase();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

let sequence = 0;

async function makeUser() {
  const [user] = await db
    .insert(users)
    .values({
      name: "Email Integration User",
      email: `email-integration-${++sequence}@example.com`,
    })
    .returning();
  return user;
}

async function makeVariant(stock = 10, price = 500) {
  const label = `email${++sequence}`;
  const category = await categoryService.createCategory({
    name: `Email ${label}`,
    slug: `email-${label}`,
  });
  const product = await productService.createProduct({
    name: `Email Product ${label}`,
    slug: `email-product-${label}`,
    categoryIds: [category.id],
  });
  const variant = await variantService.createVariant(product.id, {
    sku: `EMAIL-${label}`,
    price,
  });
  await productService.publishProduct(product.id);
  await inventoryService.setQuantity(variant.id, stock);
  return { product, variant };
}

function guestIdentity(): CartIdentity {
  const { tokenHash } = generateGuestToken();
  return { userId: null, guestTokenHash: tokenHash };
}

function validInput(email = "buyer@example.com"): CheckoutInput {
  return {
    email,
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

async function makeOrder(
  options: {
    user?: { id: string };
    email?: string;
    price?: number;
    quantity?: number;
  } = {},
) {
  const fixture = await makeVariant(10, options.price ?? 500);
  const identity: CartIdentity =
    options.user !== undefined
      ? { userId: options.user.id, guestTokenHash: null }
      : guestIdentity();

  await cartService.addItem(identity, {
    variantId: fixture.variant.id,
    quantity: options.quantity ?? 1,
  });

  const order = await createPendingOrder(
    identity,
    validInput(options.email ?? "buyer@example.com"),
  );

  return { ...fixture, order };
}

function completedPayload(options: {
  eventId: string;
  orderId: string;
  total: number;
  amountTotal?: number;
  paymentStatus?: string;
  currency?: string;
}): string {
  const amountTotal = options.amountTotal ?? options.total;
  const paymentStatus = options.paymentStatus ?? "paid";
  const currency = options.currency ?? "usd";

  return [
    "{",
    `   "id": ${JSON.stringify(options.eventId)},`,
    '   "object": "event",',
    '   "type": "checkout.session.completed",',
    '   "api_version": "2026-01-01",',
    '   "created": 1735689600,',
    '   "livemode": false,',
    '   "pending_webhooks": 1,',
    '   "request": null,',
    '   "data": {',
    '      "object": {',
    `         "id": ${JSON.stringify(`cs_${options.eventId}`)},`,
    '         "object": "checkout.session",',
    `         "client_reference_id": ${JSON.stringify(options.orderId)},`,
    `         "metadata": { "orderId": ${JSON.stringify(options.orderId)}, "orderNumber": "1001" },`,
    `         "payment_intent": ${JSON.stringify(`pi_${options.eventId}`)},`,
    `         "payment_status": ${JSON.stringify(paymentStatus)},`,
    `         "amount_total": ${amountTotal},`,
    `         "currency": ${JSON.stringify(currency)}`,
    "      }",
    "   }",
    "}",
  ].join("\r\n");
}

function expiredPayload(orderId: string, eventId: string): string {
  return [
    "{",
    `   "id": ${JSON.stringify(eventId)},`,
    '   "object": "event",',
    '   "type": "checkout.session.expired",',
    '   "api_version": "2026-01-01",',
    '   "created": 1735689600,',
    '   "livemode": false,',
    '   "pending_webhooks": 1,',
    '   "request": null,',
    '   "data": {',
    '      "object": {',
    `         "id": ${JSON.stringify(`cs_${eventId}`)},`,
    '         "object": "checkout.session",',
    `         "client_reference_id": ${JSON.stringify(orderId)},`,
    `         "metadata": { "orderId": ${JSON.stringify(orderId)} },`,
    '         "payment_intent": null,',
    '         "payment_status": "unpaid",',
    '         "amount_total": 0,',
    '         "currency": "usd"',
    "      }",
    "   }",
    "}",
  ].join("\r\n");
}

function sign(body: string): string {
  return stripe.webhooks.generateTestHeaderString({ payload: body, secret: SECRET });
}

function webhookRequest(body: string, signature: string): Request {
  return new Request(WEBHOOK_URL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "stripe-signature": signature,
    },
    body,
  });
}

async function deliver(body: string): Promise<Response> {
  return POST(webhookRequest(body, sign(body)), undefined);
}

async function readOrder(orderId: string) {
  const [order] = await db.select().from(orders).where(eq(orders.id, orderId));
  return order;
}

function requireGuestToken(token: string | null): string {
  if (token === null) {
    throw new Error("Expected a guest order access token.");
  }
  return token;
}

describe("order confirmation email — happy paths", () => {
  it("emails a paid guest order once with the snapshot and tokenized link", async () => {
    const { product, order } = await makeOrder({
      email: "guest@example.com",
      price: 2500,
      quantity: 2,
    });
    const token = requireGuestToken(order.accessToken);
    const body = completedPayload({
      eventId: "evt_email_guest",
      orderId: order.orderId,
      total: order.total,
    });

    const response = await deliver(body);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ received: true });
    expect(sendOrderConfirmationEmailMock).toHaveBeenCalledTimes(1);

    const data = sendOrderConfirmationEmailMock.mock.calls[0][0];
    expect(data.email).toBe("guest@example.com");
    expect(data.orderNumber).toBe(order.orderNumber);
    expect(data.items).toEqual([
      {
        productName: product.name,
        optionLabel: null,
        quantity: 2,
        unitPrice: 2500,
        lineTotal: 5000,
      },
    ]);
    expect(data.subtotal).toBe(5000);
    expect(data.shippingTotal).toBe(500);
    expect(data.total).toBe(5500);
    expect(data.shipping).toEqual({
      name: "Ada Lovelace",
      line1: "1 Analytical Way",
      line2: null,
      city: "London",
      region: null,
      postalCode: "SW1A 1AA",
      country: "GB",
    });
    expect(data.orderUrl).toBe(
      `${siteConfig.url}/orders/${order.orderNumber}?token=${token}`,
    );
    expect(data.formatMoney(1234)).toBe(formatPrice(1234));
  });

  it("emails a paid customer order with a token-free link", async () => {
    const user = await makeUser();
    const { order } = await makeOrder({
      user,
      email: "customer@example.com",
    });
    expect(order.accessToken).toBeNull();

    const body = completedPayload({
      eventId: "evt_email_customer",
      orderId: order.orderId,
      total: order.total,
    });

    await deliver(body);

    expect(sendOrderConfirmationEmailMock).toHaveBeenCalledTimes(1);
    const data = sendOrderConfirmationEmailMock.mock.calls[0][0];
    expect(data.email).toBe("customer@example.com");
    expect(data.orderUrl).toBe(
      `${siteConfig.url}/orders/${order.orderNumber}`,
    );
    expect(data.orderUrl).not.toContain("token=");
  });
});

describe("order confirmation email — idempotency", () => {
  it("sends once for a repeated event id and nothing for a new id on a paid order", async () => {
    const { order } = await makeOrder();
    const body = completedPayload({
      eventId: "evt_email_duplicate",
      orderId: order.orderId,
      total: order.total,
    });

    const first = await deliver(body);
    const second = await deliver(body);

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(await second.json()).toEqual({ received: true });
    expect(sendOrderConfirmationEmailMock).toHaveBeenCalledTimes(1);

    const newEventBody = completedPayload({
      eventId: "evt_email_duplicate_new",
      orderId: order.orderId,
      total: order.total,
    });
    const third = await deliver(newEventBody);

    expect(third.status).toBe(200);
    expect(sendOrderConfirmationEmailMock).toHaveBeenCalledTimes(1);
    expect((await readOrder(order.orderId)).status).toBe("paid");
  });
});

describe("order confirmation email — outcomes that send nothing", () => {
  it("sends nothing for an expired event", async () => {
    const { order } = await makeOrder();
    const response = await deliver(
      expiredPayload(order.orderId, "evt_email_expired"),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ received: true });
    expect(sendOrderConfirmationEmailMock).not.toHaveBeenCalled();
    expect((await readOrder(order.orderId)).status).toBe("cancelled");
  });

  it("sends nothing when a completed event arrives for a cancelled order", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { order } = await makeOrder();
    await cancelPendingOrder(order.orderId, "expired");

    const response = await deliver(
      completedPayload({
        eventId: "evt_email_cancelled",
        orderId: order.orderId,
        total: order.total,
      }),
    );

    expect(response.status).toBe(200);
    expect(sendOrderConfirmationEmailMock).not.toHaveBeenCalled();
    expect((await readOrder(order.orderId)).status).toBe("cancelled");
    expect(errorSpy).toHaveBeenCalledWith(
      "Reconciliation required: payment completed for a cancelled order.",
      { type: "checkout.session.completed" },
    );
  });

  it("sends nothing for an unknown order", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { order } = await makeOrder();

    const response = await deliver(
      completedPayload({
        eventId: "evt_email_unknown",
        orderId: crypto.randomUUID(),
        total: order.total,
      }),
    );

    expect(response.status).toBe(200);
    expect(sendOrderConfirmationEmailMock).not.toHaveBeenCalled();
    expect((await readOrder(order.orderId)).status).toBe("pending");
  });

  it("sends nothing on an amount mismatch", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { order } = await makeOrder();

    const response = await deliver(
      completedPayload({
        eventId: "evt_email_amount",
        orderId: order.orderId,
        total: order.total,
        amountTotal: order.total + 1,
      }),
    );

    expect(response.status).toBe(200);
    expect(sendOrderConfirmationEmailMock).not.toHaveBeenCalled();
    expect((await readOrder(order.orderId)).status).toBe("pending");
    expect(errorSpy).toHaveBeenCalledWith(
      "Reconciliation required: payment amount mismatch.",
      { type: "checkout.session.completed" },
    );
  });
});

describe("order confirmation email — failure isolation", () => {
  it("still completes the payment when the email service reports failure", async () => {
    sendOrderConfirmationEmailMock.mockResolvedValue({
      sent: false,
      reason: "send_failed",
    });
    const { order } = await makeOrder();

    const response = await deliver(
      completedPayload({
        eventId: "evt_email_send_failed",
        orderId: order.orderId,
        total: order.total,
      }),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ received: true });
    expect((await readOrder(order.orderId)).status).toBe("paid");
    expect(sendOrderConfirmationEmailMock).toHaveBeenCalledTimes(1);
  });

  it("still completes the payment when the email service throws", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    sendOrderConfirmationEmailMock.mockRejectedValue(
      new Error("email provider unavailable"),
    );
    const { order } = await makeOrder();

    const response = await deliver(
      completedPayload({
        eventId: "evt_email_send_throws",
        orderId: order.orderId,
        total: order.total,
      }),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ received: true });
    expect((await readOrder(order.orderId)).status).toBe("paid");
    expect(errorSpy).toHaveBeenCalledWith(
      "Order confirmation email failed.",
      { type: "Error" },
    );
  });
});

describe("order confirmation email — no secret leakage", () => {
  it("keeps the access token and recipient out of the response and logs", async () => {
    const email = "secret-recipient@example.com";
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const { order } = await makeOrder({ email });
    const token = requireGuestToken(order.accessToken);

    const response = await deliver(
      completedPayload({
        eventId: "evt_email_no_leak",
        orderId: order.orderId,
        total: order.total,
      }),
    );

    const responseBody = JSON.stringify(await response.json());
    const consoleOutput = JSON.stringify([
      errorSpy.mock.calls,
      warnSpy.mock.calls,
      logSpy.mock.calls,
    ]);

    for (const output of [responseBody, consoleOutput]) {
      expect(output).not.toContain(token);
      expect(output).not.toContain(email);
    }
  });
});

describe("order confirmation email — timing", () => {
  it("sends only after the payment transaction has committed", async () => {
    let statusAtSend: string | null = null;
    sendOrderConfirmationEmailMock.mockImplementation(async (data) => {
      const [row] = await db
        .select({ status: orders.status })
        .from(orders)
        .where(eq(orders.order_number, data.orderNumber));
      statusAtSend = row?.status ?? null;
      return { sent: true };
    });
    const { order } = await makeOrder();

    await deliver(
      completedPayload({
        eventId: "evt_email_after_commit",
        orderId: order.orderId,
        total: order.total,
      }),
    );

    expect(sendOrderConfirmationEmailMock).toHaveBeenCalledTimes(1);
    expect(statusAtSend).toBe("paid");
  });
});

describe("order confirmation email — concurrency", () => {
  it("sends exactly once for five simultaneous deliveries of one event", async () => {
    const { order } = await makeOrder();
    const body = completedPayload({
      eventId: "evt_email_concurrent",
      orderId: order.orderId,
      total: order.total,
    });
    const signature = sign(body);

    const results = await concurrently(
      Array.from({ length: 5 }, () => () =>
        POST(webhookRequest(body, signature), undefined),
      ),
    );

    const responses: Response[] = [];
    for (const result of results) {
      expect(result.status).toBe("fulfilled");
      if (result.status === "fulfilled" && result.value instanceof Response) {
        responses.push(result.value);
      }
    }

    expect(responses).toHaveLength(5);
    expect(responses.every((response) => response.status === 200)).toBe(true);
    expect(sendOrderConfirmationEmailMock).toHaveBeenCalledTimes(1);
    expect((await readOrder(order.orderId)).status).toBe("paid");
  });
});
