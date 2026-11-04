import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { InvariantError } from "@/lib/api/errors";
import { db } from "@/lib/db/client";
import {
  cartItems,
  inventory,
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
import {
  cancelPendingOrder,
  createPendingOrder,
  processPaymentEvent,
  type ProcessPaymentEventResult,
} from "@/modules/checkout/services/checkout-service";
import type { CheckoutInput } from "@/modules/checkout/validation";
import * as inventoryService from "@/modules/inventory/service";
import type { ProviderEvent } from "@/modules/payments/services/payment-service";
import { concurrently } from "@/test/concurrency";
import { resetDatabase } from "@/test/db";

beforeEach(resetDatabase);

afterEach(() => {
  vi.restoreAllMocks();
});

let sequence = 0;
let eventSequence = 0;

async function makeVariant(stock: number, price = 500) {
  const label = `payevents${++sequence}`;
  const category = await categoryService.createCategory({
    name: `Payment Events ${label}`,
    slug: `payment-events-${label}`,
  });
  const product = await productService.createProduct({
    name: `Payment Events Product ${label}`,
    slug: `payment-events-product-${label}`,
    categoryIds: [category.id],
  });
  const variant = await variantService.createVariant(product.id, {
    sku: `PAYEVENTS-${label}`,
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

async function makePendingOrder(stock = 10, quantity = 2, price = 500) {
  const variant = await makeVariant(stock, price);
  const identity = guestIdentity();
  await cartService.addItem(identity, {
    variantId: variant.id,
    quantity,
  });
  const order = await createPendingOrder(identity, validInput());
  return { variant, identity, order };
}

function makeEvent(overrides: Partial<ProviderEvent> = {}): ProviderEvent {
  const id = ++eventSequence;
  return {
    id: `evt_payment_events_${id}`,
    type: "checkout.session.completed",
    orderId: null,
    sessionId: `cs_payment_events_${id}`,
    paymentIntentId: `pi_payment_events_${id}`,
    paymentStatus: "paid",
    amountTotal: null,
    currency: null,
    ...overrides,
  };
}

function completedEvent(
  order: { orderId: string; total: number },
  overrides: Partial<ProviderEvent> = {},
): ProviderEvent {
  return makeEvent({
    type: "checkout.session.completed",
    orderId: order.orderId,
    paymentStatus: "paid",
    amountTotal: order.total,
    currency: "usd",
    ...overrides,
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

async function stockOf(variantId: string): Promise<number> {
  return (await inventoryService.getStock(variantId)).quantity;
}

/**
 * `concurrently` is intentionally typed as `Promise<unknown>[]`; this
 * predicate recovers the process result without an unsafe assertion.
 */
function isProcessPaymentEventResult(
  value: unknown,
): value is ProcessPaymentEventResult {
  return (
    typeof value === "object" &&
    value !== null &&
    "outcome" in value &&
    "orderId" in value
  );
}

function outcomeOf(result: PromiseSettledResult<unknown>): string {
  if (result.status !== "fulfilled") {
    return "rejected";
  }
  return isProcessPaymentEventResult(result.value)
    ? result.value.outcome
    : "unknown";
}

describe("processPaymentEvent — checkout.session.completed on a pending order", () => {
  it("marks the order paid, succeeds the payment, keeps stock reserved, and clears only purchased cart lines", async () => {
    const { variant, identity, order } = await makePendingOrder(10, 2);
    expect(await stockOf(variant.id)).toBe(8);
    const unrelated = await makeVariant(5);
    await cartService.addItem(identity, {
      variantId: unrelated.id,
      quantity: 1,
    });

    const event = completedEvent(order, {
      sessionId: "cs_paid_session",
      paymentIntentId: "pi_paid_intent",
    });

    const result = await processPaymentEvent(event);

    expect(result).toEqual({ outcome: "paid", orderId: order.orderId });

    const paidOrder = await readOrder(order.orderId);
    expect(paidOrder.status).toBe("paid");
    expect(paidOrder.paid_at).not.toBeNull();

    const payment = await readPayment(order.orderId);
    expect(payment.status).toBe("succeeded");
    expect(payment.provider_payment_intent_id).toBe("pi_paid_intent");
    expect(payment.provider_session_id).toBe("cs_paid_session");

    // Payment never touches stock: the reservation is still held.
    expect(await stockOf(variant.id)).toBe(8);

    const lines = await db.select().from(cartItems);
    expect(lines).toHaveLength(1);
    expect(lines[0].variant_id).toBe(unrelated.id);

    const events = await readEvents();
    expect(events).toHaveLength(1);
    expect(events[0].provider_event_id).toBe(event.id);
    expect(events[0].type).toBe("checkout.session.completed");
  });

  it("returns duplicate on a second delivery and changes nothing further", async () => {
    const { variant, order } = await makePendingOrder(10, 2);
    const event = completedEvent(order);

    expect(await processPaymentEvent(event)).toEqual({
      outcome: "paid",
      orderId: order.orderId,
    });
    const paidAt = (await readOrder(order.orderId)).paid_at;

    const second = await processPaymentEvent(event);

    expect(second).toEqual({ outcome: "duplicate", orderId: null });
    const orderAfter = await readOrder(order.orderId);
    expect(orderAfter.status).toBe("paid");
    expect(orderAfter.paid_at).toEqual(paidAt);
    expect((await readPayment(order.orderId)).status).toBe("succeeded");
    expect(await stockOf(variant.id)).toBe(8);
    expect(await readEvents()).toHaveLength(1);
  });

  it("ignores a completed event whose payment status is not paid", async () => {
    const { order } = await makePendingOrder(10, 2);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    const result = await processPaymentEvent(
      completedEvent(order, { paymentStatus: "unpaid" }),
    );

    expect(result).toEqual({ outcome: "ignored", orderId: order.orderId });
    expect((await readOrder(order.orderId)).status).toBe("pending");
    expect((await readPayment(order.orderId)).status).toBe("pending");
    expect(await readEvents()).toHaveLength(1);
    expect(warn).toHaveBeenCalled();
  });

  it("ignores a completed event for an order already paid", async () => {
    const { variant, order } = await makePendingOrder(10, 2);
    await processPaymentEvent(completedEvent(order));

    const result = await processPaymentEvent(completedEvent(order));

    expect(result).toEqual({ outcome: "ignored", orderId: order.orderId });
    expect((await readOrder(order.orderId)).status).toBe("paid");
    expect(await stockOf(variant.id)).toBe(8);
    expect(await readEvents()).toHaveLength(2);
  });

  it("does not re-reserve stock or mark a cancelled order paid, and logs reconciliation", async () => {
    const { variant, order } = await makePendingOrder(10, 2);
    await cancelPendingOrder(order.orderId, "expired");
    expect(await stockOf(variant.id)).toBe(10);

    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const result = await processPaymentEvent(completedEvent(order));

    expect(result).toEqual({ outcome: "ignored", orderId: order.orderId });
    expect((await readOrder(order.orderId)).status).toBe("cancelled");
    expect(await stockOf(variant.id)).toBe(10);
    expect((await readPayment(order.orderId)).status).toBe("expired");
    expect(errorSpy).toHaveBeenCalledWith(
      "Reconciliation required: payment completed for a cancelled order.",
      { type: "checkout.session.completed" },
    );

    // Fixed strings plus the event type only — never an order id.
    const logged = JSON.stringify(errorSpy.mock.calls);
    expect(logged).not.toMatch(
      /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,
    );
  });

  it("ignores an amount mismatch and a currency mismatch", async () => {
    const cases: Array<{ label: string; overrides: Partial<ProviderEvent> }> = [
      { label: "amount", overrides: { amountTotal: 1 } },
      { label: "currency", overrides: { currency: "eur" } },
    ];

    for (const testCase of cases) {
      await resetDatabase();
      const { order } = await makePendingOrder(10, 2);
      const errorSpy = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});

      const result = await processPaymentEvent(
        completedEvent(order, testCase.overrides),
      );

      expect(result, testCase.label).toEqual({
        outcome: "ignored",
        orderId: order.orderId,
      });
      expect((await readOrder(order.orderId)).status, testCase.label).toBe(
        "pending",
      );
      expect((await readPayment(order.orderId)).status, testCase.label).toBe(
        "pending",
      );
      expect(errorSpy).toHaveBeenCalledWith(
        "Reconciliation required: payment amount mismatch.",
        { type: "checkout.session.completed" },
      );
      errorSpy.mockRestore();
    }
  });

  it("succeeds when the order's cart was deleted before payment", async () => {
    const { order } = await makePendingOrder(10, 2);
    await db
      .update(orders)
      .set({ cart_id: null })
      .where(eq(orders.id, order.orderId));

    const result = await processPaymentEvent(completedEvent(order));

    expect(result).toEqual({ outcome: "paid", orderId: order.orderId });
    expect((await readOrder(order.orderId)).status).toBe("paid");
    expect((await readPayment(order.orderId)).status).toBe("succeeded");
  });
});

describe("processPaymentEvent — expiry and failure", () => {
  it("cancels a pending order on checkout.session.expired and restores stock once", async () => {
    const { variant, order } = await makePendingOrder(10, 2);
    expect(await stockOf(variant.id)).toBe(8);

    const result = await processPaymentEvent(
      makeEvent({
        type: "checkout.session.expired",
        orderId: order.orderId,
        paymentStatus: "unpaid",
      }),
    );

    expect(result).toEqual({ outcome: "cancelled", orderId: order.orderId });
    expect((await readOrder(order.orderId)).status).toBe("cancelled");
    expect((await readPayment(order.orderId)).status).toBe("expired");
    expect(await stockOf(variant.id)).toBe(10);
    expect(await readEvents()).toHaveLength(1);
  });

  it("cancels a pending order on async_payment_failed and restores stock", async () => {
    const { variant, order } = await makePendingOrder(10, 2);

    const result = await processPaymentEvent(
      makeEvent({
        type: "checkout.session.async_payment_failed",
        orderId: order.orderId,
        paymentStatus: "unpaid",
      }),
    );

    expect(result).toEqual({ outcome: "cancelled", orderId: order.orderId });
    expect((await readOrder(order.orderId)).status).toBe("cancelled");
    expect((await readPayment(order.orderId)).status).toBe("failed");
    expect(await stockOf(variant.id)).toBe(10);
  });

  it("ignores an expired event after the order is paid", async () => {
    const { variant, order } = await makePendingOrder(10, 2);
    await processPaymentEvent(completedEvent(order));

    const result = await processPaymentEvent(
      makeEvent({ type: "checkout.session.expired", orderId: order.orderId }),
    );

    expect(result).toEqual({ outcome: "ignored", orderId: order.orderId });
    expect((await readOrder(order.orderId)).status).toBe("paid");
    expect((await readPayment(order.orderId)).status).toBe("succeeded");
    expect(await stockOf(variant.id)).toBe(8);
  });
});

describe("processPaymentEvent — irrelevant events", () => {
  it("records and ignores an event with no order id", async () => {
    await makePendingOrder(10, 2);

    const event = makeEvent({ orderId: null });
    const result = await processPaymentEvent(event);

    expect(result).toEqual({ outcome: "ignored", orderId: null });
    expect(await readEvents()).toHaveLength(1);
    const [order] = await db.select().from(orders);
    expect(order.status).toBe("pending");
    expect(await db.select().from(cartItems)).toHaveLength(1);
  });

  it("records and ignores an event whose order id matches no order", async () => {
    await makePendingOrder(10, 2);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const unknownOrderId = crypto.randomUUID();

    const result = await processPaymentEvent(
      makeEvent({ orderId: unknownOrderId }),
    );

    expect(result).toEqual({ outcome: "ignored", orderId: unknownOrderId });
    expect(await readEvents()).toHaveLength(1);
    const [order] = await db.select().from(orders);
    expect(order.status).toBe("pending");
    expect(warn).toHaveBeenCalled();
  });

  it("records and ignores an unrelated event type", async () => {
    await makePendingOrder(10, 2);

    const result = await processPaymentEvent(
      makeEvent({ type: "payment_intent.succeeded", orderId: null }),
    );

    expect(result).toEqual({ outcome: "ignored", orderId: null });
    expect(await readEvents()).toHaveLength(1);
    expect((await readEvents())[0].type).toBe("payment_intent.succeeded");
    expect((await db.select().from(orders))[0].status).toBe("pending");
  });
});

describe("processPaymentEvent — rollback", () => {
  it("rolls the event claim back when stock release fails, then reprocesses on retry", async () => {
    const { variant, order } = await makePendingOrder(10, 2);
    await db.delete(inventory).where(eq(inventory.variant_id, variant.id));

    const event = makeEvent({
      type: "checkout.session.expired",
      orderId: order.orderId,
    });

    const failure = await processPaymentEvent(event).catch(
      (error: unknown) => error,
    );

    expect(failure).toBeInstanceOf(InvariantError);
    expect(await readEvents()).toHaveLength(0);
    expect((await readOrder(order.orderId)).status).toBe("pending");

    await inventoryService.setQuantity(variant.id, 8);

    const retry = await processPaymentEvent(event);

    expect(retry).toEqual({ outcome: "cancelled", orderId: order.orderId });
    expect((await readOrder(order.orderId)).status).toBe("cancelled");
    expect(await stockOf(variant.id)).toBe(10);
    expect(await readEvents()).toHaveLength(1);
  });
});

describe("processPaymentEvent — concurrency", () => {
  it("lets exactly one of five simultaneous deliveries of one event win", async () => {
    const { variant, identity, order } = await makePendingOrder(10, 2);
    await cartService.addItem(identity, {
      variantId: variant.id,
      quantity: 1,
    });

    const event = completedEvent(order, { amountTotal: order.total });
    const results = await concurrently(
      Array.from({ length: 5 }, () => () => processPaymentEvent(event)),
    );

    expect(results.every((result) => result.status === "fulfilled")).toBe(true);
    const outcomes = results.map(outcomeOf);
    expect(outcomes.filter((outcome) => outcome === "paid")).toHaveLength(1);
    expect(outcomes.filter((outcome) => outcome === "duplicate")).toHaveLength(
      4,
    );

    expect(await readEvents()).toHaveLength(1);
    expect((await readOrder(order.orderId)).status).toBe("paid");
    expect((await readPayment(order.orderId)).status).toBe("succeeded");
    expect(await stockOf(variant.id)).toBe(8);
    expect(await db.select().from(cartItems)).toHaveLength(0);
  });

  it("settles a simultaneous completed/expired race into exactly one final state", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    for (let attempt = 0; attempt < 3; attempt += 1) {
      await resetDatabase();
      const { variant, order } = await makePendingOrder(10, 2);

      const completed = completedEvent(order);
      const expired = makeEvent({
        type: "checkout.session.expired",
        orderId: order.orderId,
      });

      const results = await concurrently([
        () => processPaymentEvent(completed),
        () => processPaymentEvent(expired),
      ]);

      expect(
        results.every((result) => result.status === "fulfilled"),
        `attempt ${attempt}`,
      ).toBe(true);

      const outcomes = results.map(outcomeOf).sort();
      expect(
        [
          ["cancelled", "ignored"],
          ["ignored", "paid"],
        ],
        `attempt ${attempt}`,
      ).toContainEqual(outcomes);

      const finalOrder = await readOrder(order.orderId);
      const finalPayment = await readPayment(order.orderId);
      const stock = await stockOf(variant.id);
      expect(stock).toBeGreaterThanOrEqual(0);

      if (finalOrder.status === "paid") {
        expect(stock).toBe(8);
        expect(finalPayment.status).toBe("succeeded");
        expect(outcomes).toContain("paid");
      } else {
        expect(finalOrder.status).toBe("cancelled");
        expect(stock).toBe(10);
        expect(finalPayment.status).toBe("expired");
        expect(outcomes).toContain("cancelled");
      }
    }

    errorSpy.mockRestore();
  });
});
