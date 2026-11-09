import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { OrderLinkData } from "@/modules/notifications/templates/order-link";

const { sendOrderLinkEmailMock } = vi.hoisted(() => ({
  sendOrderLinkEmailMock: vi.fn<
    (data: OrderLinkData) => Promise<{ sent: boolean; reason?: string }>
  >(),
}));

vi.mock("@/modules/notifications/services/email-service", () => ({
  sendOrderLinkEmail: sendOrderLinkEmailMock,
}));

import { POST } from "@/app/api/orders/resend-link/route";
import { siteConfig } from "@/lib/config/site";
import { db } from "@/lib/db/client";
import { orders } from "@/lib/db/schema";
import { generateOrderAccessToken } from "@/modules/orders/access-token";
import { ORDER_LOOKUP_GENERIC_MESSAGE } from "@/modules/orders/lookup";
import {
  requestOrderLinkResend,
  type OrderLinkResend,
} from "@/modules/orders/services/order-service";
import { concurrently } from "@/test/concurrency";
import { resetDatabase } from "@/test/db";

beforeEach(async () => {
  sendOrderLinkEmailMock.mockReset();
  sendOrderLinkEmailMock.mockResolvedValue({ sent: true });
  await resetDatabase();
});

let sequence = 0;

async function insertOrder(
  overrides: Partial<typeof orders.$inferInsert> = {},
) {
  const [row] = await db
    .insert(orders)
    .values({
      email: `order-link-${++sequence}@example.com`,
      status: "paid",
      subtotal: 500,
      shipping_total: 500,
      total: 1000,
      shipping_name: "Ada Lovelace",
      shipping_line1: "1 Analytical Way",
      shipping_city: "London",
      shipping_postal_code: "SW1A 1AA",
      shipping_country: "GB",
      access_token: generateOrderAccessToken(),
      ...overrides,
    })
    .returning();
  return row;
}

async function readOrder(orderId: string) {
  const [row] = await db.select().from(orders).where(eq(orders.id, orderId));
  return row ?? null;
}

function lookupRequest(body: unknown): Request {
  return new Request("http://test/api/orders/resend-link", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function postLookup(body: unknown): Promise<Response> {
  return POST(lookupRequest(body), undefined);
}

describe("requestOrderLinkResend — matching", () => {
  it("returns the link data and stamps link_sent_at for a matching paid guest order", async () => {
    const order = await insertOrder({ email: "Buyer@Example.com" });

    const match = await requestOrderLinkResend(db, {
      orderNumber: order.order_number,
      email: "buyer@example.com",
    });

    expect(match).toEqual({
      orderNumber: order.order_number,
      email: "Buyer@Example.com",
      accessToken: order.access_token,
    });

    const after = await readOrder(order.id);
    expect(after?.link_sent_at).toBeInstanceOf(Date);
  });

  it("matches shipped and delivered orders too", async () => {
    for (const status of ["shipped", "delivered"] as const) {
      const order = await insertOrder({ status });
      const match = await requestOrderLinkResend(db, {
        orderNumber: order.order_number,
        email: order.email,
      });
      expect(match, status).not.toBeNull();
    }
  });
});

describe("requestOrderLinkResend — rejected inputs", () => {
  it("returns null for a different email and leaves link_sent_at unset", async () => {
    const order = await insertOrder({ email: "buyer@example.com" });

    const match = await requestOrderLinkResend(db, {
      orderNumber: order.order_number,
      email: "other@example.com",
    });

    expect(match).toBeNull();
    expect((await readOrder(order.id))?.link_sent_at).toBeNull();
  });

  it("returns null for pending and cancelled orders", async () => {
    for (const status of ["pending", "cancelled"] as const) {
      const order = await insertOrder({ status });
      const match = await requestOrderLinkResend(db, {
        orderNumber: order.order_number,
        email: order.email,
      });
      expect(match, status).toBeNull();
      expect((await readOrder(order.id))?.link_sent_at, status).toBeNull();
    }
  });

  it("returns null when the order has no guest access token", async () => {
    const order = await insertOrder({ access_token: null });

    const match = await requestOrderLinkResend(db, {
      orderNumber: order.order_number,
      email: order.email,
    });

    expect(match).toBeNull();
  });

  it("returns null for an unknown order number", async () => {
    const match = await requestOrderLinkResend(db, {
      orderNumber: 999_999_999,
      email: "buyer@example.com",
    });

    expect(match).toBeNull();
  });
});

describe("requestOrderLinkResend — cooldown", () => {
  it("rejects a resend inside ten minutes and allows one after it", async () => {
    const order = await insertOrder();

    await db
      .update(orders)
      .set({ link_sent_at: sql`now() - interval '9 minutes'` })
      .where(eq(orders.id, order.id));

    expect(
      await requestOrderLinkResend(db, {
        orderNumber: order.order_number,
        email: order.email,
      }),
    ).toBeNull();

    await db
      .update(orders)
      .set({ link_sent_at: sql`now() - interval '11 minutes'` })
      .where(eq(orders.id, order.id));

    expect(
      await requestOrderLinkResend(db, {
        orderNumber: order.order_number,
        email: order.email,
      }),
    ).not.toBeNull();
  });

  it("lets exactly one of five simultaneous requests win", async () => {
    const order = await insertOrder();

    const results = await concurrently(
      Array.from(
        { length: 5 },
        () => () =>
          requestOrderLinkResend(db, {
            orderNumber: order.order_number,
            email: order.email,
          }),
      ),
    );

    const matches = results
      .filter(
        (result): result is PromiseFulfilledResult<OrderLinkResend | null> =>
          result.status === "fulfilled",
      )
      .map((result) => result.value)
      .filter((value): value is OrderLinkResend => value !== null);

    expect(matches).toHaveLength(1);
  });
});

describe("POST /api/orders/resend-link", () => {
  it("returns the generic message and sends the tokenized link for a match", async () => {
    const order = await insertOrder({ email: "lookup@example.com" });

    const response = await postLookup({
      orderNumber: String(order.order_number),
      email: "LOOKUP@example.com",
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({
      message: ORDER_LOOKUP_GENERIC_MESSAGE,
    });

    expect(sendOrderLinkEmailMock).toHaveBeenCalledTimes(1);
    const data = sendOrderLinkEmailMock.mock.calls[0][0];
    expect(data.orderNumber).toBe(order.order_number);
    expect(data.email).toBe(order.email);
    expect(data.orderUrl).toBe(
      `${siteConfig.url}/orders/${order.order_number}?token=${order.access_token}`,
    );

    expect((await readOrder(order.id))?.link_sent_at).toBeInstanceOf(Date);
  });

  it("returns the same response body for a match and a non-match", async () => {
    const order = await insertOrder({ email: "lookup@example.com" });

    const match = await postLookup({
      orderNumber: order.order_number,
      email: order.email,
    });
    const noMatch = await postLookup({
      orderNumber: 999_999_999,
      email: "nobody@example.com",
    });

    expect(await match.text()).toBe(await noMatch.text());
  });

  it("does not send for a non-match, invalid fields, or invalid JSON", async () => {
    const order = await insertOrder({ email: "lookup@example.com" });

    const wrongEmail = await postLookup({
      orderNumber: order.order_number,
      email: "other@example.com",
    });
    const invalidFields = await postLookup({
      orderNumber: "not-a-number",
      email: "not-an-email",
    });
    const invalidJson = await postLookup("{");

    for (const response of [wrongEmail, invalidFields, invalidJson]) {
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        message: ORDER_LOOKUP_GENERIC_MESSAGE,
      });
    }

    expect(sendOrderLinkEmailMock).not.toHaveBeenCalled();
  });

  it("never puts the access token in the response", async () => {
    const order = await insertOrder({ email: "lookup@example.com" });
    if (order.access_token === null) {
      throw new Error("Expected a guest access token fixture.");
    }

    const response = await postLookup({
      orderNumber: order.order_number,
      email: order.email,
    });
    const body = JSON.stringify(await response.json());

    expect(body).not.toContain(order.access_token);
  });
});
