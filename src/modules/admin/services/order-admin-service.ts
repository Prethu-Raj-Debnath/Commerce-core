/**
 * Admin order read + fulfillment service (DEC-027, DEC-030, DEC-040, DEC-042).
 *
 * Reads are called directly by Admin Server Components. Fulfillment mutations
 * are called by the thin PATCH Route Handler inside a transaction the caller
 * owns, so the `FOR UPDATE` lock and the status update commit atomically.
 */
import { asc, desc, eq } from "drizzle-orm";

import {
  BadRequestError,
  ConflictError,
  InvariantError,
  NotFoundError,
} from "@/lib/api/errors";
import { db } from "@/lib/db/client";
import { orderItems, orders, payments } from "@/lib/db/schema";
import type { DbExecutor } from "@/lib/db/types";
import { cancelPendingOrder } from "@/modules/checkout/services/checkout-service";
import * as orderService from "@/modules/orders/services/order-service";
import * as paymentRecordService from "@/modules/payments/services/payment-record-service";
import * as paymentService from "@/modules/payments/services/payment-service";

export const ORDER_STATUSES = [
  "pending",
  "paid",
  "shipped",
  "delivered",
  "cancelled",
] as const;

export type AdminOrderStatus = (typeof ORDER_STATUSES)[number];

export function isAdminOrderStatus(value: string): value is AdminOrderStatus {
  return (ORDER_STATUSES as readonly string[]).includes(value);
}

export type AdminOrderSummary = {
  orderNumber: number;
  email: string;
  status: string;
  subtotal: number;
  shippingTotal: number;
  total: number;
  createdAt: Date;
  paidAt: Date | null;
};

export type AdminOrderDetail = {
  orderNumber: number;
  status: string;
  email: string;
  createdAt: Date;
  paidAt: Date | null;
  subtotal: number;
  shippingTotal: number;
  total: number;
  shipping: {
    name: string;
    line1: string;
    line2: string | null;
    city: string;
    region: string | null;
    postalCode: string;
    country: string;
  };
  items: {
    productName: string;
    sku: string;
    optionLabel: string | null;
    unitPrice: number;
    quantity: number;
    lineTotal: number;
  }[];
  payment: {
    status: string;
    amount: number;
  } | null;
};

export type FulfillmentStatus = "shipped" | "delivered";

const ORDER_LIST_DEFAULT_LIMIT = 50;
const ORDER_LIST_MAX_LIMIT = 100;

function normalizeStatusFilter(
  status?: string,
): AdminOrderStatus | undefined {
  const term = status?.trim();
  if (!term) {
    return undefined;
  }
  if (!isAdminOrderStatus(term)) {
    throw new BadRequestError("Invalid order status.");
  }
  return term;
}

/**
 * Orders for the admin list, newest first. An optional `status` filters to one
 * state; an unknown value is rejected at this boundary so callers cannot
 * silently send a typo and get an unfiltered list.
 */
export async function listAdminOrders(
  executor: DbExecutor = db,
  status?: string,
  limit: number = ORDER_LIST_DEFAULT_LIMIT,
  offset: number = 0,
): Promise<AdminOrderSummary[]> {
  const statusFilter = normalizeStatusFilter(status);
  const boundedLimit = Math.min(
    ORDER_LIST_MAX_LIMIT,
    Math.max(1, Math.trunc(limit)),
  );
  const boundedOffset = Math.max(0, Math.trunc(offset));

  return executor
    .select({
      orderNumber: orders.order_number,
      email: orders.email,
      status: orders.status,
      subtotal: orders.subtotal,
      shippingTotal: orders.shipping_total,
      total: orders.total,
      createdAt: orders.created_at,
      paidAt: orders.paid_at,
    })
    .from(orders)
    .where(statusFilter ? eq(orders.status, statusFilter) : undefined)
    .orderBy(desc(orders.created_at), desc(orders.order_number))
    .limit(boundedLimit)
    .offset(boundedOffset);
}

/**
 * One order snapshot with its line items and payment record. No live product
 * or price lookup happens here — `order_items` is the immutable snapshot
 * (DEC-034).
 */
export async function getAdminOrderDetail(
  executor: DbExecutor = db,
  orderNumber: number,
): Promise<AdminOrderDetail | null> {
  const [order] = await executor
    .select()
    .from(orders)
    .where(eq(orders.order_number, orderNumber))
    .limit(1);

  if (!order) {
    return null;
  }

  const itemRows = await executor
    .select({
      productName: orderItems.product_name,
      sku: orderItems.variant_sku,
      optionLabel: orderItems.option_label,
      unitPrice: orderItems.unit_price,
      quantity: orderItems.quantity,
    })
    .from(orderItems)
    .where(eq(orderItems.order_id, order.id))
    .orderBy(asc(orderItems.created_at), asc(orderItems.id));

  const [payment] = await executor
    .select({
      status: payments.status,
      amount: payments.amount,
    })
    .from(payments)
    .where(eq(payments.order_id, order.id))
    .limit(1);

  return {
    orderNumber: order.order_number,
    status: order.status,
    email: order.email,
    createdAt: order.created_at,
    paidAt: order.paid_at,
    subtotal: order.subtotal,
    shippingTotal: order.shipping_total,
    total: order.total,
    shipping: {
      name: order.shipping_name,
      line1: order.shipping_line1,
      line2: order.shipping_line2,
      city: order.shipping_city,
      region: order.shipping_region,
      postalCode: order.shipping_postal_code,
      country: order.shipping_country,
    },
    items: itemRows.map((item) => ({
      ...item,
      lineTotal: item.unitPrice * item.quantity,
    })),
    payment: payment ?? null,
  };
}

/**
 * Apply an admin fulfillment transition inside the caller's transaction.
 *
 * The row lock serializes competing admins for the same order. Only
 * `paid -> shipped` and `shipped -> delivered` are legal
 * (`docs/architecture/checkout-flow.md`); terminal or skipped states are
 * rejected before any write.
 */
export async function transitionOrderStatus(
  executor: DbExecutor,
  orderNumber: number,
  targetStatus: FulfillmentStatus,
): Promise<void> {
  const [order] = await executor
    .select({ id: orders.id, status: orders.status })
    .from(orders)
    .where(eq(orders.order_number, orderNumber))
    .for("update")
    .limit(1);

  if (!order) {
    throw new NotFoundError("Order not found.");
  }

  const currentStatus = order.status;

  if (currentStatus === targetStatus) {
    throw new ConflictError(`Order is already ${targetStatus}.`);
  }
  if (currentStatus === "delivered") {
    throw new ConflictError("Delivered orders are final.");
  }

  const expectedSource = targetStatus === "shipped" ? "paid" : "shipped";
  if (currentStatus !== expectedSource) {
    throw new InvariantError(
      `Cannot mark a ${currentStatus} order as ${targetStatus}.`,
    );
  }

  await executor
    .update(orders)
    .set({ status: targetStatus, updated_at: new Date() })
    .where(eq(orders.id, order.id));
}

/**
 * Cancel a pending order as an admin backstop (DEC-042).
 *
 * Stripe is expired before the local cancellation so a customer cannot pay
 * for stock after its reservation has been released. The provider call runs
 * outside a database transaction; the shared Checkout cancellation primitive
 * then atomically locks the order, releases stock, and expires its payment.
 */
export async function cancelPendingOrderByAdmin(
  orderNumber: number,
): Promise<void> {
  const [order] = await db
    .select({ id: orders.id, status: orders.status })
    .from(orders)
    .where(eq(orders.order_number, orderNumber))
    .limit(1);

  if (!order) {
    throw new NotFoundError("Order not found.");
  }
  if (order.status === "cancelled") {
    throw new ConflictError("Order is already cancelled.");
  }
  if (order.status !== "pending") {
    throw new InvariantError(`Cannot cancel a ${order.status} order.`);
  }

  const sessionId = await paymentRecordService.getProviderSessionId(
    db,
    order.id,
  );
  if (sessionId !== null) {
    const outcome = await paymentService.expireCheckoutSession(sessionId);
    if (outcome === "completed") {
      throw new ConflictError(
        "Order payment has already completed and cannot be cancelled.",
      );
    }
  }

  const cancelled = await cancelPendingOrder(order.id, "expired");
  if (cancelled) {
    return;
  }

  const currentStatus = await orderService.getOrderStatus(db, order.id);
  if (currentStatus === "cancelled") {
    throw new ConflictError("Order is already cancelled.");
  }
  if (
    currentStatus === "paid" ||
    currentStatus === "shipped" ||
    currentStatus === "delivered"
  ) {
    throw new ConflictError(
      "Order payment has already completed and cannot be cancelled.",
    );
  }
  throw new ConflictError("Order could not be cancelled.");
}
