/**
 * Orders module service (DEC-034).
 *
 * Passive data owner: Checkout has already validated everything and passes a
 * complete snapshot. This service stores exactly what it is given and never
 * reads prices or display data from anywhere else.
 */
import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  sql,
} from "drizzle-orm";

import { getTableColumns } from "drizzle-orm";
import { orderItems, orders } from "@/lib/db/schema";
import type { DbExecutor } from "@/lib/db/types";
import { accessTokensMatch } from "../access-token";

/**
 * Days a guest bearer `access_token` remains valid for URL-based reads and
 * link resends (SEC-006, DEC-057). Verified account owners (`user_id`) retain
 * permanent access to claimed orders via DEC-052.
 */
export const GUEST_ORDER_TOKEN_TTL_DAYS = 90;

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

export type OrderViewStatus = (typeof orders.$inferSelect)["status"];

export type OrderViewItem = {
  productName: string;
  sku: string;
  optionLabel: string | null;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
};

export type OrderViewShipping = {
  name: string;
  line1: string;
  line2: string | null;
  city: string;
  region: string | null;
  postalCode: string;
  country: string;
};

/**
 * Customer-facing order snapshot (DEC-034). Deliberately contains no row ids,
 * `user_id`, `cart_id`, access token, or payment/provider fields.
 */
export type OrderView = {
  orderNumber: number;
  status: OrderViewStatus;
  email: string;
  createdAt: Date;
  paidAt: Date | null;
  subtotal: number;
  shippingTotal: number;
  total: number;
  shipping: OrderViewShipping;
  items: OrderViewItem[];
};

export type OrderViewer = {
  orderNumber: number;
  userId: string | null;
  accessToken: string | null;
};

type OrderRow = typeof orders.$inferSelect;

async function readOrderItems(
  executor: DbExecutor,
  orderId: string,
): Promise<OrderViewItem[]> {
  const rows = await executor
    .select({
      productName: orderItems.product_name,
      sku: orderItems.variant_sku,
      optionLabel: orderItems.option_label,
      unitPrice: orderItems.unit_price,
      quantity: orderItems.quantity,
    })
    .from(orderItems)
    .where(eq(orderItems.order_id, orderId))
    .orderBy(asc(orderItems.created_at), asc(orderItems.id));

  return rows.map((row) => ({
    ...row,
    lineTotal: row.unitPrice * row.quantity,
  }));
}

/**
 * The single order → view mapping. Both the authorized viewer path and the
 * internal confirmation read use it, so their snapshots can never drift.
 */
function toOrderView(order: OrderRow, items: OrderViewItem[]): OrderView {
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
    items,
  };
}

/**
 * Read one order for viewing, authorizing the viewer exactly as DEC-034
 * requires: the owner (`orders.user_id`) or a caller holding the order's
 * access token. A customer order stores a `NULL` access token, so a supplied
 * token can never open it. "Not found" and "not allowed" are both `null` —
 * callers cannot distinguish them.
 *
 * Display data comes only from the immutable `order_items` snapshot; no
 * variant or product join and no price recomputation ever happens here.
 */
export async function getOrderForViewer(
  executor: DbExecutor,
  viewer: OrderViewer,
): Promise<OrderView | null> {
  const [row] = await executor
    .select({
      order: getTableColumns(orders),
      tokenWithinTtl: sql<boolean>`${orders.created_at} >= now() - interval '${sql.raw(String(GUEST_ORDER_TOKEN_TTL_DAYS))} days'`,
    })
    .from(orders)
    .where(eq(orders.order_number, viewer.orderNumber))
    .limit(1);

  if (!row) {
    return null;
  }

  const { order, tokenWithinTtl } = row;
  const authorizedByOwner =
    viewer.userId !== null && order.user_id === viewer.userId;
  const authorizedByGuestToken =
    tokenWithinTtl && accessTokensMatch(order.access_token, viewer.accessToken);

  if (!authorizedByOwner && !authorizedByGuestToken) {
    return null;
  }

  return toOrderView(order, await readOrderItems(executor, order.id));
}

/**
 * Attach unclaimed guest orders whose email matches the supplied address to
 * the supplied user (DEC-052).
 *
 * Orders must not call Authentication or any other module: the caller decides
 * whether the identity is trustworthy (under DEC-052, `emailVerified === true`
 * on the user row) and passes the user id and email. Matching is
 * case-insensitive because email addresses are. The guest `access_token` is
 * deliberately untouched, so the previous holder's order link keeps working.
 *
 * One statement; returns the number of orders claimed.
 */
export async function claimGuestOrdersByEmail(
  executor: DbExecutor,
  data: { userId: string; email: string },
): Promise<number> {
  const rows = await executor
    .update(orders)
    .set({ user_id: data.userId, updated_at: new Date() })
    .where(
      and(
        isNull(orders.user_id),
        sql`lower(${orders.email}) = lower(${data.email})`,
      ),
    )
    .returning({ id: orders.id });

  return rows.length;
}

/**
 * Orders that represent a completed purchase. `pending` and `cancelled` rows
 * are payment attempts (DEC-034), so they are hidden from history and are not
 * eligible for a replacement link.
 */
const PURCHASED_ORDER_STATUSES = ["paid", "shipped", "delivered"] as const;

export type OrderLinkResend = {
  orderNumber: number;
  email: string;
  accessToken: string;
};

/** Minutes a guest must wait between replacement links for the same order. */
export const ORDER_LINK_RESEND_COOLDOWN_MINUTES = 10;

/**
 * Claim the right to resend one guest order link (DEC-054).
 *
 * This is deliberately a single guarded UPDATE: the cooldown check, the status
 * and email match, and the `link_sent_at` write happen atomically, so
 * concurrent requests can never both win. `link_sent_at` is set before the
 * caller sends anything; a failed provider send therefore still consumes the
 * cooldown, which is preferable to letting one order be hammered.
 *
 * Returns the minimum Notifications needs, or null when nothing matched. The
 * caller (the route handler) is responsible for sending the email; Orders must
 * not call Notifications. The database clock, not JavaScript time, evaluates
 * the cooldown. Never log the returned token.
 */
export async function requestOrderLinkResend(
  executor: DbExecutor,
  data: { orderNumber: number; email: string },
): Promise<OrderLinkResend | null> {
  const [row] = await executor
    .update(orders)
    .set({ link_sent_at: sql`now()` })
    .where(
      and(
        eq(orders.order_number, data.orderNumber),
        sql`lower(${orders.email}) = lower(${data.email})`,
        inArray(orders.status, [...PURCHASED_ORDER_STATUSES]),
        isNotNull(orders.access_token),
        sql`${orders.created_at} >= now() - interval '${sql.raw(String(GUEST_ORDER_TOKEN_TTL_DAYS))} days'`,
        sql`(
          ${orders.link_sent_at} IS NULL
          OR ${orders.link_sent_at} < now() - interval '${sql.raw(String(ORDER_LINK_RESEND_COOLDOWN_MINUTES))} minutes'
        )`,
      ),
    )
    .returning({
      orderNumber: orders.order_number,
      email: orders.email,
      accessToken: orders.access_token,
    });

  if (row === undefined || row.accessToken === null) {
    return null;
  }

  return {
    orderNumber: row.orderNumber,
    email: row.email,
    accessToken: row.accessToken,
  };
}

export type OrderSummary = {
  orderNumber: number;
  status: OrderViewStatus;
  createdAt: Date;
  total: number;
  itemCount: number;
};

const ORDER_HISTORY_DEFAULT_LIMIT = 50;
const ORDER_HISTORY_MIN_LIMIT = 1;
const ORDER_HISTORY_MAX_LIMIT = 100;

/**
 * A customer's purchase history, newest first (DEC-034).
 *
 * Only `paid`, `shipped`, and `delivered` orders are purchases; `pending` and
 * `cancelled` rows never appear. Line counts are aggregated in the same
 * statement as the listing, so the page issues no per-order follow-up query.
 * The projection carries no ids, tokens, email, or address.
 *
 * `limit` is clamped to 1..100. Ties on `created_at` are broken by the
 * descending order number so the list is deterministic.
 */
export async function listOrdersForUser(
  executor: DbExecutor,
  userId: string,
  limit: number = ORDER_HISTORY_DEFAULT_LIMIT,
): Promise<OrderSummary[]> {
  const boundedLimit = Math.min(
    ORDER_HISTORY_MAX_LIMIT,
    Math.max(ORDER_HISTORY_MIN_LIMIT, Math.trunc(limit)),
  );

  return executor
    .select({
      orderNumber: orders.order_number,
      status: orders.status,
      createdAt: orders.created_at,
      total: orders.total,
      itemCount: sql<number>`coalesce(sum(${orderItems.quantity}), 0)::int`,
    })
    .from(orders)
    .leftJoin(orderItems, eq(orderItems.order_id, orders.id))
    .where(
      and(
        eq(orders.user_id, userId),
        inArray(orders.status, [...PURCHASED_ORDER_STATUSES]),
      ),
    )
    .groupBy(
      orders.id,
      orders.order_number,
      orders.status,
      orders.created_at,
      orders.total,
    )
    .orderBy(desc(orders.created_at), desc(orders.order_number))
    .limit(boundedLimit);
}

export type OrderConfirmationSource = {
  view: OrderView;
  accessToken: string | null;
  userId: string | null;
};

/**
 * Internal read for the post-payment confirmation email (DEC-010).
 *
 * Deliberately performs NO authorization: it is read by the Stripe webhook,
 * which has already authenticated the provider. Never call this from a route
 * handler, page, or any other request-facing path — use `getOrderForViewer`
 * there.
 */
export async function getOrderConfirmationData(
  executor: DbExecutor,
  orderId: string,
): Promise<OrderConfirmationSource | null> {
  const [order] = await executor
    .select()
    .from(orders)
    .where(eq(orders.id, orderId))
    .limit(1);

  if (!order) {
    return null;
  }

  return {
    view: toOrderView(order, await readOrderItems(executor, order.id)),
    accessToken: order.access_token,
    userId: order.user_id,
  };
}
