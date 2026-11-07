import { eq } from "drizzle-orm";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { expireCheckoutSessionMock, getSession } = vi.hoisted(() => ({
  expireCheckoutSessionMock: vi.fn(),
  getSession: vi.fn(),
}));

vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
}));

vi.mock("@/lib/auth", () => ({
  auth: { api: { getSession } },
}));

vi.mock("@/modules/payments/services/payment-service", () => ({
  expireCheckoutSession: expireCheckoutSessionMock,
}));

import AdminOrderDetailPage from "@/app/(admin)/admin/orders/[orderNumber]/page";
import AdminOrdersPage from "@/app/(admin)/admin/orders/page";
import { POST } from "@/app/api/admin/orders/[orderNumber]/cancel/route";
import { PATCH } from "@/app/api/admin/orders/[orderNumber]/status/route";
import {
  BadRequestError,
  ConflictError,
  InvariantError,
  NotFoundError,
  PaymentProviderError,
} from "@/lib/api/errors";
import { db } from "@/lib/db/client";
import { orderItems, orders, payments, products, variants } from "@/lib/db/schema";
import { formatPrice } from "@/lib/utils";
import {
  cancelPendingOrderByAdmin,
  getAdminOrderDetail,
  listAdminOrders,
  transitionOrderStatus,
} from "@/modules/admin/services/order-admin-service";
import * as categoryService from "@/modules/catalog/services/category-service";
import * as productService from "@/modules/catalog/services/product-service";
import * as variantService from "@/modules/catalog/services/variant-service";
import {
  createPendingOrder,
  cancelPendingOrder,
} from "@/modules/checkout/services/checkout-service";
import * as inventoryService from "@/modules/inventory/service";
import { generateGuestToken } from "@/modules/cart/guest-token";
import * as cartService from "@/modules/cart/services/cart-service";
import type { CartIdentity } from "@/modules/cart/services/cart-service";
import * as paymentRecordService from "@/modules/payments/services/payment-record-service";
import type { CheckoutInput } from "@/modules/checkout/validation";
import {
  concurrently,
  firstRejection,
  fulfilledCount,
} from "@/test/concurrency";
import { resetDatabase } from "@/test/db";

beforeEach(async () => {
  getSession.mockReset();
  getSession.mockResolvedValue(null);
  expireCheckoutSessionMock.mockReset();
  await resetDatabase();
});

type OrderStatus = (typeof orders.$inferSelect)["status"];
type PaymentStatus = (typeof payments.$inferSelect)["status"];

let sequence = 0;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

async function makeOrder(
  options: {
    status: OrderStatus;
    subtotal?: number;
    shippingTotal?: number;
    email?: string;
    createdAt?: Date;
    paidAt?: Date | null;
  },
) {
  const subtotal = options.subtotal ?? 1000;
  const shippingTotal = options.shippingTotal ?? 0;

  const [order] = await db
    .insert(orders)
    .values({
      email: options.email ?? `admin-order-${++sequence}@example.com`,
      status: options.status,
      subtotal,
      shipping_total: shippingTotal,
      total: subtotal + shippingTotal,
      shipping_name: "Admin Buyer",
      shipping_line1: "1 Admin Order Street",
      shipping_line2: null,
      shipping_city: "London",
      shipping_region: "Greater London",
      shipping_postal_code: "SW1A 1AA",
      shipping_country: "GB",
      ...(options.createdAt ? { created_at: options.createdAt } : {}),
      ...(options.paidAt !== undefined ? { paid_at: options.paidAt } : {}),
    })
    .returning({
      id: orders.id,
      orderNumber: orders.order_number,
      status: orders.status,
      email: orders.email,
      subtotal: orders.subtotal,
      shippingTotal: orders.shipping_total,
      total: orders.total,
      createdAt: orders.created_at,
      paidAt: orders.paid_at,
    });

  return order;
}

async function makeItem(
  orderId: string,
  options: {
    quantity?: number;
    unitPrice?: number;
    productName?: string;
    optionLabel?: string | null;
  } = {},
) {
  const label = `ao${++sequence}`;
  const unitPrice = options.unitPrice ?? 1000;

  const [product] = await db
    .insert(products)
    .values({
      name: options.productName ?? `Admin Order Product ${label}`,
      slug: `admin-order-product-${label}`,
      status: "published",
    })
    .returning();

  const [variant] = await db
    .insert(variants)
    .values({
      product_id: product.id,
      sku: `ADMIN-ORDER-${label}`,
      price: unitPrice,
    })
    .returning();

  await db.insert(orderItems).values({
    order_id: orderId,
    variant_id: variant.id,
    product_name: product.name,
    variant_sku: variant.sku,
    option_label: options.optionLabel ?? null,
    unit_price: unitPrice,
    quantity: options.quantity ?? 1,
  });

  return { product, variant };
}

async function makePayment(
  orderId: string,
  options: { amount: number; status?: PaymentStatus },
) {
  const label = `pay${++sequence}`;
  const [payment] = await db
    .insert(payments)
    .values({
      order_id: orderId,
      status: options.status ?? "succeeded",
      amount: options.amount,
      provider_session_id: `cs_test_${label}`,
      provider_payment_intent_id: `pi_test_${label}`,
    })
    .returning();

  return payment;
}

function cancellationCheckoutInput(): CheckoutInput {
  return {
    email: "cancellation-buyer@example.com",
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

async function makePendingOrderForCancellation(
  stock = 10,
  quantity = 2,
) {
  const label = `cancel${++sequence}`;
  const category = await categoryService.createCategory({
    name: `Cancellation ${label}`,
    slug: `cancellation-${label}`,
  });
  const product = await productService.createProduct({
    name: `Cancellation Product ${label}`,
    slug: `cancellation-product-${label}`,
    categoryIds: [category.id],
  });
  const variant = await variantService.createVariant(product.id, {
    sku: `CANCELLATION-${label}`,
    price: 500,
  });
  await productService.publishProduct(product.id);
  await inventoryService.setQuantity(variant.id, stock);

  const { tokenHash } = generateGuestToken();
  const identity: CartIdentity = { userId: null, guestTokenHash: tokenHash };
  await cartService.addItem(identity, { variantId: variant.id, quantity });

  const order = await createPendingOrder(identity, cancellationCheckoutInput());
  return { order, quantity, stock, variant };
}

async function transition(
  orderNumber: number,
  status: "shipped" | "delivered",
): Promise<void> {
  await db.transaction((tx) =>
    transitionOrderStatus(tx, orderNumber, status),
  );
}

async function readStatus(orderNumber: number): Promise<string | undefined> {
  const [row] = await db
    .select({ status: orders.status })
    .from(orders)
    .where(eq(orders.order_number, orderNumber));
  return row?.status;
}

function adminSession() {
  return {
    user: {
      id: "usr_admin_1",
      email: "admin@example.com",
      name: "Admin User",
      role: "admin",
    },
    session: { id: "sess_admin_1", userId: "usr_admin_1" },
  };
}

function customerSession() {
  return {
    user: {
      id: "usr_customer_1",
      email: "customer@example.com",
      name: "Customer User",
      role: "customer",
    },
    session: { id: "sess_customer_1", userId: "usr_customer_1" },
  };
}

/** redirect() rejects with a Next-managed digest containing NEXT_REDIRECT. */
async function expectRedirect(
  promise: Promise<unknown>,
  destination: string,
): Promise<void> {
  const error = await promise.then(
    () => null,
    (thrown: unknown) => thrown,
  );
  expect(error).not.toBeNull();
  const digest = String((error as { digest?: string }).digest ?? "");
  expect(digest).toContain("NEXT_REDIRECT");
  expect(digest).toContain(destination);
}

/** notFound() rejects with a Next-managed 404 digest. */
async function expectNotFound(promise: Promise<unknown>): Promise<void> {
  const error = await promise.then(
    () => null,
    (thrown: unknown) => thrown,
  );
  expect(error).not.toBeNull();
  const digest = String((error as { digest?: string }).digest ?? "");
  expect(digest).toMatch(/NEXT_HTTP_ERROR_FALLBACK|NEXT_NOT_FOUND/);
  expect(digest).toContain("404");
}

async function renderOrdersPage(
  params: { status?: string } = {},
): Promise<string> {
  return renderToStaticMarkup(
    await AdminOrdersPage({ searchParams: Promise.resolve(params) }),
  );
}

async function renderOrderDetail(orderNumber: number | string): Promise<string> {
  return renderToStaticMarkup(
    await AdminOrderDetailPage({
      params: Promise.resolve({ orderNumber: String(orderNumber) }),
    }),
  );
}

function patchRequest(body: unknown): Request {
  return new Request("http://localhost/api/admin/orders/1000/status", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function patchOrderStatus(
  orderNumber: string,
  body: unknown,
): Promise<Response> {
  return PATCH(patchRequest(body), {
    params: Promise.resolve({ orderNumber }),
  });
}

function cancelRequest(): Request {
  return new Request("http://localhost/api/admin/orders/1000/cancel", {
    method: "POST",
  });
}

async function cancelOrder(orderNumber: string): Promise<Response> {
  return POST(cancelRequest(), { params: Promise.resolve({ orderNumber }) });
}

async function readPaymentStatus(orderId: string): Promise<string | undefined> {
  const [row] = await db
    .select({ status: payments.status })
    .from(payments)
    .where(eq(payments.order_id, orderId));
  return row?.status;
}

async function errorCode(response: Response): Promise<string | undefined> {
  const payload: unknown = await response.json();
  if (!isRecord(payload) || !isRecord(payload.error)) {
    return undefined;
  }
  return typeof payload.error.code === "string"
    ? payload.error.code
    : undefined;
}

describe("listAdminOrders", () => {
  it("lists all orders newest first and filters by a valid status", async () => {
    const pending = await makeOrder({
      status: "pending",
      createdAt: new Date("2026-01-01T12:00:00.000Z"),
    });
    const paid = await makeOrder({
      status: "paid",
      subtotal: 2500,
      shippingTotal: 500,
      email: "paid@example.com",
      createdAt: new Date("2026-01-02T12:00:00.000Z"),
      paidAt: new Date("2026-01-02T13:00:00.000Z"),
    });
    const shipped = await makeOrder({
      status: "shipped",
      createdAt: new Date("2026-01-03T12:00:00.000Z"),
    });
    const delivered = await makeOrder({
      status: "delivered",
      createdAt: new Date("2026-01-04T12:00:00.000Z"),
    });

    const all = await listAdminOrders(db);
    expect(all.map((order) => order.orderNumber)).toEqual([
      delivered.orderNumber,
      shipped.orderNumber,
      paid.orderNumber,
      pending.orderNumber,
    ]);

    const paidOnly = await listAdminOrders(db, "paid");
    expect(paidOnly).toHaveLength(1);
    expect(paidOnly[0]).toMatchObject({
      orderNumber: paid.orderNumber,
      email: "paid@example.com",
      status: "paid",
      subtotal: 2500,
      shippingTotal: 500,
      total: 3000,
      paidAt: new Date("2026-01-02T13:00:00.000Z"),
    });

    const shippedOnly = await listAdminOrders(db, "shipped");
    expect(shippedOnly.map((order) => order.orderNumber)).toEqual([
      shipped.orderNumber,
    ]);
  });

  it("rejects an unknown status filter at the service boundary", async () => {
    await expect(listAdminOrders(db, "bogus")).rejects.toBeInstanceOf(
      BadRequestError,
    );
  });

  it("applies limit and offset in newest-first order", async () => {
    const created = [];
    for (let index = 0; index < 4; index += 1) {
      created.push(
        await makeOrder({
          status: "paid",
          createdAt: new Date(
            new Date("2026-02-01T12:00:00.000Z").getTime() +
              index * 60_000,
          ),
        }),
      );
    }
    const newestFirst = [...created].reverse();

    const firstPage = await listAdminOrders(db, undefined, 2, 0);
    const secondPage = await listAdminOrders(db, undefined, 2, 2);

    expect(firstPage.map((order) => order.orderNumber)).toEqual([
      newestFirst[0].orderNumber,
      newestFirst[1].orderNumber,
    ]);
    expect(secondPage.map((order) => order.orderNumber)).toEqual([
      newestFirst[2].orderNumber,
      newestFirst[3].orderNumber,
    ]);
  });
});

describe("getAdminOrderDetail", () => {
  it("returns the order snapshot, line items, and payment record", async () => {
    const order = await makeOrder({
      status: "paid",
      subtotal: 2000,
      shippingTotal: 500,
      email: "detail@example.com",
      createdAt: new Date("2026-03-01T12:00:00.000Z"),
      paidAt: new Date("2026-03-01T12:05:00.000Z"),
    });
    const widget = await makeItem(order.id, {
      quantity: 2,
      unitPrice: 1000,
      productName: "Order Widget",
      optionLabel: "Size: M",
    });
    const gadget = await makeItem(order.id, {
      quantity: 1,
      unitPrice: 500,
      productName: "Order Gadget",
      optionLabel: null,
    });
    await makePayment(order.id, { amount: 2500 });

    const detail = await getAdminOrderDetail(db, order.orderNumber);
    if (detail === null) {
      throw new Error("Expected the order detail fixture to exist.");
    }

    expect(detail).toMatchObject({
      orderNumber: order.orderNumber,
      status: "paid",
      email: "detail@example.com",
      createdAt: new Date("2026-03-01T12:00:00.000Z"),
      paidAt: new Date("2026-03-01T12:05:00.000Z"),
      subtotal: 2000,
      shippingTotal: 500,
      total: 2500,
      shipping: {
        name: "Admin Buyer",
        line1: "1 Admin Order Street",
        line2: null,
        city: "London",
        region: "Greater London",
        postalCode: "SW1A 1AA",
        country: "GB",
      },
      payment: {
        status: "succeeded",
        amount: 2500,
      },
    });

    const bySku = new Map(detail.items.map((item) => [item.sku, item]));
    expect(bySku.get(widget.variant.sku)).toEqual({
      productName: "Order Widget",
      sku: widget.variant.sku,
      optionLabel: "Size: M",
      unitPrice: 1000,
      quantity: 2,
      lineTotal: 2000,
    });
    expect(bySku.get(gadget.variant.sku)).toEqual({
      productName: "Order Gadget",
      sku: gadget.variant.sku,
      optionLabel: null,
      unitPrice: 500,
      quantity: 1,
      lineTotal: 500,
    });
  });

  it("returns a null payment when the order has no payment record", async () => {
    const order = await makeOrder({ status: "pending" });

    const detail = await getAdminOrderDetail(db, order.orderNumber);

    expect(detail?.payment).toBeNull();
    expect(detail?.items).toEqual([]);
  });

  it("returns null for an unknown order number", async () => {
    const detail = await getAdminOrderDetail(db, 999_999);

    expect(detail).toBeNull();
  });
});

describe("transitionOrderStatus", () => {
  it("moves paid -> shipped -> delivered", async () => {
    const order = await makeOrder({ status: "paid" });

    await transition(order.orderNumber, "shipped");
    expect(await readStatus(order.orderNumber)).toBe("shipped");

    await transition(order.orderNumber, "delivered");
    expect(await readStatus(order.orderNumber)).toBe("delivered");
  });

  it("rejects transitions from states that are not the legal source", async () => {
    const pending = await makeOrder({ status: "pending" });
    const cancelled = await makeOrder({ status: "cancelled" });
    const paid = await makeOrder({ status: "paid" });

    await expect(
      transition(pending.orderNumber, "shipped"),
    ).rejects.toBeInstanceOf(InvariantError);
    await expect(
      transition(cancelled.orderNumber, "shipped"),
    ).rejects.toBeInstanceOf(InvariantError);
    // Skipping the shipped step is not allowed.
    await expect(
      transition(paid.orderNumber, "delivered"),
    ).rejects.toBeInstanceOf(InvariantError);
  });

  it("treats delivered as terminal and rejects duplicate states", async () => {
    const shipped = await makeOrder({ status: "shipped" });
    const delivered = await makeOrder({ status: "delivered" });

    await expect(
      transition(shipped.orderNumber, "shipped"),
    ).rejects.toBeInstanceOf(ConflictError);

    await expect(
      transition(delivered.orderNumber, "shipped"),
    ).rejects.toBeInstanceOf(ConflictError);
    await expect(
      transition(delivered.orderNumber, "delivered"),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it("throws NotFoundError for an unknown order", async () => {
    await expect(transition(999_999, "shipped")).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });
});

describe("PATCH /api/admin/orders/[orderNumber]/status", () => {
  it("marks a paid order shipped for an admin", async () => {
    const order = await makeOrder({ status: "paid" });
    getSession.mockResolvedValue(adminSession());

    const response = await patchOrderStatus(String(order.orderNumber), {
      status: "shipped",
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true });
    expect(await readStatus(order.orderNumber)).toBe("shipped");
  });

  it("rejects unauthenticated and non-admin callers", async () => {
    const order = await makeOrder({ status: "paid" });

    getSession.mockResolvedValue(null);
    const unauthenticated = await patchOrderStatus(
      String(order.orderNumber),
      { status: "shipped" },
    );
    expect(unauthenticated.status).toBe(401);
    expect(await errorCode(unauthenticated)).toBe("UNAUTHORIZED");

    getSession.mockResolvedValue(customerSession());
    const forbidden = await patchOrderStatus(String(order.orderNumber), {
      status: "shipped",
    });
    expect(forbidden.status).toBe(403);
    expect(await errorCode(forbidden)).toBe("FORBIDDEN");

    expect(await readStatus(order.orderNumber)).toBe("paid");
  });

  it("validates the body status and the order number", async () => {
    const order = await makeOrder({ status: "paid" });
    getSession.mockResolvedValue(adminSession());

    const paidBody = await patchOrderStatus(String(order.orderNumber), {
      status: "paid",
    });
    expect(paidBody.status).toBe(400);
    expect(await errorCode(paidBody)).toBe("BAD_REQUEST");

    const missingBody = await patchOrderStatus(String(order.orderNumber), {});
    expect(missingBody.status).toBe(400);
    expect(await errorCode(missingBody)).toBe("BAD_REQUEST");

    for (const invalid of ["abc", "1.5", "0", "-3"]) {
      const response = await patchOrderStatus(invalid, { status: "shipped" });
      expect(response.status, invalid).toBe(400);
      expect(await errorCode(response), invalid).toBe("BAD_REQUEST");
    }

    expect(await readStatus(order.orderNumber)).toBe("paid");
  });

  it("maps a missing order and an illegal transition to domain errors", async () => {
    const pending = await makeOrder({ status: "pending" });
    getSession.mockResolvedValue(adminSession());

    const missing = await patchOrderStatus("999999", { status: "shipped" });
    expect(missing.status).toBe(404);
    expect(await errorCode(missing)).toBe("NOT_FOUND");

    const illegal = await patchOrderStatus(String(pending.orderNumber), {
      status: "shipped",
    });
    expect(illegal.status).toBe(422);
    expect(await errorCode(illegal)).toBe("INVARIANT_VIOLATION");

    expect(await readStatus(pending.orderNumber)).toBe("pending");
  });

  it("returns a conflict for a delivered order", async () => {
    const delivered = await makeOrder({ status: "delivered" });
    getSession.mockResolvedValue(adminSession());

    const response = await patchOrderStatus(String(delivered.orderNumber), {
      status: "shipped",
    });

    expect(response.status).toBe(409);
    expect(await errorCode(response)).toBe("CONFLICT");
  });
});

describe("cancelPendingOrderByAdmin", () => {
  it("expires a provider session, cancels the order, and restores reserved stock", async () => {
    expireCheckoutSessionMock.mockResolvedValue("expired");
    const { order, quantity, stock, variant } =
      await makePendingOrderForCancellation();
    await paymentRecordService.setProviderSessionId(
      db,
      order.orderId,
      "cs_test_admin_cancel",
    );

    expect((await inventoryService.getStock(variant.id)).quantity).toBe(
      stock - quantity,
    );

    await cancelPendingOrderByAdmin(order.orderNumber);

    expect(expireCheckoutSessionMock).toHaveBeenCalledTimes(1);
    expect(expireCheckoutSessionMock).toHaveBeenCalledWith(
      "cs_test_admin_cancel",
    );
    expect(await readStatus(order.orderNumber)).toBe("cancelled");
    expect(await readPaymentStatus(order.orderId)).toBe("expired");
    expect((await inventoryService.getStock(variant.id)).quantity).toBe(stock);
  });

  it("cancels a null-session pending order immediately and restores stock", async () => {
    const { order, quantity, stock, variant } =
      await makePendingOrderForCancellation();

    await cancelPendingOrderByAdmin(order.orderNumber);

    expect(expireCheckoutSessionMock).not.toHaveBeenCalled();
    expect(await readStatus(order.orderNumber)).toBe("cancelled");
    expect(await readPaymentStatus(order.orderId)).toBe("expired");
    expect((await inventoryService.getStock(variant.id)).quantity).toBe(
      stock,
    );
    expect(quantity).toBeGreaterThan(0);
  });

  it("leaves local state untouched when Stripe reports the session completed", async () => {
    expireCheckoutSessionMock.mockResolvedValue("completed");
    const { order, quantity, stock, variant } =
      await makePendingOrderForCancellation();
    await paymentRecordService.setProviderSessionId(
      db,
      order.orderId,
      "cs_test_completed",
    );

    await expect(
      cancelPendingOrderByAdmin(order.orderNumber),
    ).rejects.toBeInstanceOf(ConflictError);

    expect(await readStatus(order.orderNumber)).toBe("pending");
    expect(await readPaymentStatus(order.orderId)).toBe("pending");
    expect((await inventoryService.getStock(variant.id)).quantity).toBe(
      stock - quantity,
    );
  });

  it("returns a provider error from the route without releasing stock", async () => {
    expireCheckoutSessionMock.mockRejectedValue(new PaymentProviderError());
    const { order, quantity, stock, variant } =
      await makePendingOrderForCancellation();
    await paymentRecordService.setProviderSessionId(
      db,
      order.orderId,
      "cs_test_provider_failure",
    );
    getSession.mockResolvedValue(adminSession());

    const response = await cancelOrder(String(order.orderNumber));

    expect(response.status).toBe(502);
    expect(await errorCode(response)).toBe("PAYMENT_PROVIDER_ERROR");
    expect(await readStatus(order.orderNumber)).toBe("pending");
    expect(await readPaymentStatus(order.orderId)).toBe("pending");
    expect((await inventoryService.getStock(variant.id)).quantity).toBe(
      stock - quantity,
    );
  });

  it("rejects non-pending and cancelled orders without calling Stripe", async () => {
    for (const status of ["paid", "shipped", "delivered"] as const) {
      const { order, quantity, stock, variant } =
        await makePendingOrderForCancellation();
      await db
        .update(orders)
        .set({ status })
        .where(eq(orders.id, order.orderId));

      await expect(
        cancelPendingOrderByAdmin(order.orderNumber),
      ).rejects.toBeInstanceOf(InvariantError);
      expect((await inventoryService.getStock(variant.id)).quantity).toBe(
        stock - quantity,
      );
    }

    const cancelled = await makePendingOrderForCancellation();
    await cancelPendingOrder(cancelled.order.orderId, "expired");

    await expect(
      cancelPendingOrderByAdmin(cancelled.order.orderNumber),
    ).rejects.toBeInstanceOf(ConflictError);
    expect(
      (await inventoryService.getStock(cancelled.variant.id)).quantity,
    ).toBe(cancelled.stock);
    expect(expireCheckoutSessionMock).not.toHaveBeenCalled();
  });

  it("releases stock exactly once for simultaneous cancellations", async () => {
    const { order, stock, variant } = await makePendingOrderForCancellation();

    const results = await concurrently([
      () => cancelPendingOrderByAdmin(order.orderNumber),
      () => cancelPendingOrderByAdmin(order.orderNumber),
    ]);

    expect(fulfilledCount(results)).toBe(1);
    expect(firstRejection(results)).toBeInstanceOf(ConflictError);
    expect(await readStatus(order.orderNumber)).toBe("cancelled");
    expect((await inventoryService.getStock(variant.id)).quantity).toBe(stock);
  });
});

describe("POST /api/admin/orders/[orderNumber]/cancel", () => {
  it("enforces admin access and validates the order number", async () => {
    const { order } = await makePendingOrderForCancellation();

    const unauthenticated = await cancelOrder(String(order.orderNumber));
    expect(unauthenticated.status).toBe(401);
    expect(await errorCode(unauthenticated)).toBe("UNAUTHORIZED");

    getSession.mockResolvedValue(customerSession());
    const forbidden = await cancelOrder(String(order.orderNumber));
    expect(forbidden.status).toBe(403);
    expect(await errorCode(forbidden)).toBe("FORBIDDEN");

    getSession.mockResolvedValue(adminSession());
    for (const invalid of ["abc", "1.5", "0", "-3"]) {
      const response = await cancelOrder(invalid);
      expect(response.status, invalid).toBe(400);
      expect(await errorCode(response), invalid).toBe("BAD_REQUEST");
    }

    const missing = await cancelOrder("999999");
    expect(missing.status).toBe(404);
    expect(await errorCode(missing)).toBe("NOT_FOUND");
  });

  it("cancels a pending order for an admin", async () => {
    const { order } = await makePendingOrderForCancellation();
    getSession.mockResolvedValue(adminSession());

    const response = await cancelOrder(String(order.orderNumber));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true });
    expect(await readStatus(order.orderNumber)).toBe("cancelled");
  });
});

describe("Admin orders list page", () => {
  it("renders orders, totals, status badges, and detail links", async () => {
    const paid = await makeOrder({
      status: "paid",
      subtotal: 12500,
      email: "paid-list@example.com",
    });
    const pending = await makeOrder({
      status: "pending",
      subtotal: 700,
      email: "pending-list@example.com",
    });

    getSession.mockResolvedValue(adminSession());

    const html = await renderOrdersPage();

    expect(html).toContain("Orders");
    expect(html).toContain("paid-list@example.com");
    expect(html).toContain("pending-list@example.com");
    expect(html).toContain(`href="/admin/orders/${paid.orderNumber}"`);
    expect(html).toContain(`href="/admin/orders/${pending.orderNumber}"`);
    expect(html).toContain("Paid");
    expect(html).toContain("Pending");
    expect(html).toContain(formatPrice(12500));
    expect(html).toContain('href="/admin/orders?status=paid"');
    expect(html).toContain('href="/admin/orders?status=delivered"');
  });

  it("filters the table by the status query parameter", async () => {
    const paid = await makeOrder({
      status: "paid",
      email: "paid-filter@example.com",
    });
    const shipped = await makeOrder({
      status: "shipped",
      email: "shipped-filter@example.com",
    });

    getSession.mockResolvedValue(adminSession());

    const html = await renderOrdersPage({ status: "paid" });

    expect(html).toContain(`href="/admin/orders/${paid.orderNumber}"`);
    expect(html).not.toContain(`href="/admin/orders/${shipped.orderNumber}"`);
    expect(html).toContain("paid-filter@example.com");
    expect(html).not.toContain("shipped-filter@example.com");
  });
});

describe("Admin order detail page", () => {
  it("offers Cancel Pending Order only for pending orders", async () => {
    getSession.mockResolvedValue(adminSession());

    const pending = await makeOrder({ status: "pending" });
    const pendingHtml = await renderOrderDetail(pending.orderNumber);
    expect(pendingHtml).toContain("Cancel Pending Order");

    for (const status of ["paid", "shipped", "delivered", "cancelled"] as const) {
      const order = await makeOrder({ status });
      const html = await renderOrderDetail(order.orderNumber);
      expect(html).not.toContain("Cancel Pending Order");
    }
  });

  it("renders the header, shipping address, items, totals, payment, and paid actions", async () => {
    const order = await makeOrder({
      status: "paid",
      subtotal: 2000,
      shippingTotal: 500,
      email: "detail-page@example.com",
    });
    const item = await makeItem(order.id, {
      quantity: 2,
      unitPrice: 1000,
      productName: "Widget",
      optionLabel: "Size: M",
    });
    const payment = await makePayment(order.id, { amount: 2500 });

    getSession.mockResolvedValue(adminSession());

    const html = await renderOrderDetail(order.orderNumber);

    expect(html).toContain(`#ORD-${order.orderNumber}`);
    expect(html).toContain("detail-page@example.com");
    expect(html).toContain("Admin Buyer");
    expect(html).toContain("1 Admin Order Street");
    expect(html).toContain("London");

    expect(html).toContain("Line Items");
    expect(html).toContain("Widget");
    expect(html).toContain(item.variant.sku);
    expect(html).toContain("Size: M");
    expect(html).toContain(formatPrice(1000));
    expect(html).toContain(formatPrice(2000));

    expect(html).toContain(formatPrice(2000));
    expect(html).toContain(formatPrice(500));
    expect(html).toContain(formatPrice(2500));

    expect(html).toContain("Payment");
    expect(html).toContain("Succeeded");
    expect(html).not.toContain(String(payment.provider_session_id));
    expect(html).not.toContain(String(payment.provider_payment_intent_id));
    expect(html).not.toContain("cs_test_");
    expect(html).not.toContain("pi_test_");

    expect(html).toContain("Mark as Shipped");
    expect(html).not.toContain("Mark as Delivered");
  });

  it("offers Mark as Delivered only for shipped orders", async () => {
    const order = await makeOrder({ status: "shipped" });

    getSession.mockResolvedValue(adminSession());

    const html = await renderOrderDetail(order.orderNumber);

    expect(html).toContain("Mark as Delivered");
    expect(html).not.toContain("Mark as Shipped");
  });

  it("offers no fulfillment action for delivered orders", async () => {
    const order = await makeOrder({ status: "delivered" });

    getSession.mockResolvedValue(adminSession());

    const html = await renderOrderDetail(order.orderNumber);

    expect(html).not.toContain("Mark as Shipped");
    expect(html).not.toContain("Mark as Delivered");
  });

  it("renders a no-payment state and 404s for invalid or unknown order numbers", async () => {
    const order = await makeOrder({ status: "pending" });
    getSession.mockResolvedValue(adminSession());

    const html = await renderOrderDetail(order.orderNumber);
    expect(html).toContain("No payment record.");

    await expectNotFound(renderOrderDetail("abc"));
    await expectNotFound(renderOrderDetail(999_999));
  });
});

describe("Admin order page authorization", () => {
  it("renders 403 and no order data for authenticated non-admins", async () => {
    const order = await makeOrder({
      status: "paid",
      email: "hidden-order@example.com",
    });
    getSession.mockResolvedValue(customerSession());

    const listHtml = await renderOrdersPage();
    expect(listHtml).toContain("403 — Access Denied");
    expect(listHtml).not.toContain("hidden-order@example.com");

    const detailHtml = await renderOrderDetail(order.orderNumber);
    expect(detailHtml).toContain("403 — Access Denied");
    expect(detailHtml).not.toContain("hidden-order@example.com");
  });

  it("redirects unauthenticated visitors to sign-in with the orders return path", async () => {
    getSession.mockResolvedValue(null);

    await expectRedirect(
      AdminOrdersPage({ searchParams: Promise.resolve({}) }),
      "/sign-in?callbackUrl=%2Fadmin%2Forders",
    );

    await expectRedirect(
      AdminOrderDetailPage({
        params: Promise.resolve({ orderNumber: "1000" }),
      }),
      "/sign-in?callbackUrl=%2Fadmin%2Forders%2F1000",
    );
  });
});
