/**
 * Orders module service (DEC-034).
 *
 * Passive data owner: Checkout has already validated everything and passes a
 * complete snapshot. This service stores exactly what it is given and never
 * reads prices or display data from anywhere else.
 */
import { and, eq, sql } from "drizzle-orm";

import { orderItems, orders } from "@/lib/db/schema";
import type { DbExecutor } from "@/lib/db/types";

export type ShippingSnapshot = {
  name: string;
  line1: string;
  line2?: string;
  city: string;
  region?: string;
  postalCode: string;
  country: string;
};

export type PendingOrderItem = {
  variantId: string;
  productName: string;
  sku: string;
  optionLabel: string | null;
  unitPrice: number;
  quantity: number;
};

export type InsertPendingOrderData = {
  userId: string | null;
  email: string;
  cartId: string;
  subtotal: number;
  shippingTotal: number;
  total: number;
  accessToken: string | null;
  shipping: ShippingSnapshot;
  items: PendingOrderItem[];
};

export type InsertedPendingOrder = {
  orderId: string;
  orderNumber: number;
  accessToken: string | null;
};

export async function insertPendingOrder(
  executor: DbExecutor,
  data: InsertPendingOrderData,
): Promise<InsertedPendingOrder> {
  const [order] = await executor
    .insert(orders)
    .values({
      user_id: data.userId,
      email: data.email,
      status: "pending",
      subtotal: data.subtotal,
      shipping_total: data.shippingTotal,
      total: data.total,
      shipping_name: data.shipping.name,
      shipping_line1: data.shipping.line1,
      shipping_line2: data.shipping.line2 ?? null,
      shipping_city: data.shipping.city,
      shipping_region: data.shipping.region ?? null,
      shipping_postal_code: data.shipping.postalCode,
      shipping_country: data.shipping.country,
      access_token: data.accessToken,
      cart_id: data.cartId,
    })
    .returning({ id: orders.id, order_number: orders.order_number });

  await executor.insert(orderItems).values(
    data.items.map((item) => ({
      order_id: order.id,
      variant_id: item.variantId,
      product_name: item.productName,
      variant_sku: item.sku,
      option_label: item.optionLabel,
      unit_price: item.unitPrice,
      quantity: item.quantity,
    })),
  );

  return {
    orderId: order.id,
    orderNumber: order.order_number,
    accessToken: data.accessToken,
  };
}

/**
 * Apply the guarded `pending → cancelled` transition (checkout-flow.md):
 * lock the order row first, then update only if it is still `pending`.
 *
 * Returns true only when this call performed the transition. A concurrent
 * cancellation that already won returns false, so the caller releases stock
 * exactly once. Locking before the guarded UPDATE keeps the lock order
 * (orders before inventory) explicit and avoids surprising the caller's
 * transaction.
 */
export async function cancelPendingOrderRow(
  executor: DbExecutor,
  orderId: string,
): Promise<boolean> {
  await executor
    .select({ id: orders.id })
    .from(orders)
    .where(eq(orders.id, orderId))
    .for("update")
    .limit(1);

  const rows = await executor
    .update(orders)
    .set({ status: "cancelled", updated_at: new Date() })
    .where(and(eq(orders.id, orderId), eq(orders.status, "pending")))
    .returning({ id: orders.id });

  return rows.length > 0;
}

export type LockedOrder = {
  id: string;
  status: string;
  total: number;
  cartId: string | null;
};

/**
 * Lock an order row (`SELECT … FOR UPDATE`) for a webhook transition
 * (checkout-flow.md T3). Returns null when the id matches no order. The lock
 * serializes competing paid/cancelled handlers for the same order.
 */
export async function lockOrder(
  executor: DbExecutor,
  orderId: string,
): Promise<LockedOrder | null> {
  const [row] = await executor
    .select({
      id: orders.id,
      status: orders.status,
      total: orders.total,
      cartId: orders.cart_id,
    })
    .from(orders)
    .where(eq(orders.id, orderId))
    .for("update")
    .limit(1);

  return row ?? null;
}

/**
 * Apply the guarded `pending → paid` transition. Returns true only when this
 * call performed it; `paid_at` is set at the same moment.
 */
export async function markOrderPaid(
  executor: DbExecutor,
  orderId: string,
): Promise<boolean> {
  const rows = await executor
    .update(orders)
    .set({
      status: "paid",
      paid_at: sql`now()`,
      updated_at: new Date(),
    })
    .where(and(eq(orders.id, orderId), eq(orders.status, "pending")))
    .returning({ id: orders.id });

  return rows.length > 0;
}

/**
 * The variant quantities held by an order's snapshot, for reservation
 * release. Read-only; the caller owns the transaction.
 */
export async function getOrderItemQuantities(
  executor: DbExecutor,
  orderId: string,
): Promise<{ variantId: string; quantity: number }[]> {
  return executor
    .select({
      variantId: orderItems.variant_id,
      quantity: orderItems.quantity,
    })
    .from(orderItems)
    .where(eq(orderItems.order_id, orderId));
}

export type PendingOrderForCart = {
  orderId: string;
  ageSeconds: number;
};

/**
 * The cart's single pending order, if any (DEC-037). `ageSeconds` is computed
 * by the database clock — never in JavaScript — so the age rule is immune to
 * host clock skew (DEC-037).
 */
export async function findPendingOrderForCart(
  executor: DbExecutor,
  cartId: string,
): Promise<PendingOrderForCart | null> {
  const [row] = await executor
    .select({
      orderId: orders.id,
      ageSeconds: sql<number>`extract(epoch from (now() - ${orders.created_at}))::double precision`,
    })
    .from(orders)
    .where(and(eq(orders.cart_id, cartId), eq(orders.status, "pending")))
    .limit(1);

  return row ?? null;
}

/** The current status of an order, or null when it does not exist. */
export async function getOrderStatus(
  executor: DbExecutor,
  orderId: string,
): Promise<string | null> {
  const [row] = await executor
    .select({ status: orders.status })
    .from(orders)
    .where(eq(orders.id, orderId))
    .limit(1);

  return row?.status ?? null;
}
