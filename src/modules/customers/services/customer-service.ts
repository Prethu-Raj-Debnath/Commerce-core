/**
 * Customers module read service (DEC-030, DEC-040).
 *
 * Admin Server Components call this directly for reads; it performs no
 * authorization. Every admin page guards with `authorizeAdminPage` before
 * calling it, so no customer query runs for an unauthorized visitor.
 *
 * Only `paid`, `shipped`, and `delivered` orders are purchases (DEC-034,
 * DEC-039); `pending` and `cancelled` rows are payment attempts and never
 * contribute to spend or completed-order counts.
 */
import { and, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";

import { db } from "@/lib/db/client";
import { orderItems, orders, users } from "@/lib/db/schema";
import type { DbExecutor } from "@/lib/db/types";

export type AdminCustomerSummary = {
  id: string;
  name: string;
  email: string;
  role: string;
  createdAt: Date;
  orderCount: number;
  totalSpent: number;
};

export type AdminCustomerDetail = {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  role: string;
  createdAt: Date;
  orders: {
    orderNumber: number;
    status: string;
    total: number;
    createdAt: Date;
    itemCount: number;
  }[];
  totalSpent: number;
  orderCount: number;
};

const PURCHASE_STATUSES = ["paid", "shipped", "delivered"] as const;
const PURCHASE_STATUS_SET: ReadonlySet<string> = new Set(PURCHASE_STATUSES);

const CUSTOMER_LIST_DEFAULT_LIMIT = 50;
const CUSTOMER_LIST_MAX_LIMIT = 100;

/**
 * Customers with their completed-order count and lifetime spend.
 *
 * Optional `search` matches `users.name` or `users.email` case-insensitively
 * (ILIKE substring). The order join is filtered inside the join predicate, so
 * customers with no purchases still appear with `orderCount = 0` and
 * `totalSpent = 0`.
 */
export async function listAdminCustomers(
  executor: DbExecutor = db,
  search?: string,
  limit: number = CUSTOMER_LIST_DEFAULT_LIMIT,
  offset: number = 0,
): Promise<AdminCustomerSummary[]> {
  const term = search?.trim();
  const boundedLimit = Math.min(
    CUSTOMER_LIST_MAX_LIMIT,
    Math.max(1, Math.trunc(limit)),
  );
  const boundedOffset = Math.max(0, Math.trunc(offset));

  return executor
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      role: users.role,
      createdAt: users.createdAt,
      orderCount: sql<number>`count(${orders.id})::int`,
      totalSpent: sql<string>`coalesce(sum(${orders.total}), 0)::bigint`.mapWith(
        Number,
      ),
    })
    .from(users)
    .leftJoin(
      orders,
      and(
        eq(orders.user_id, users.id),
        inArray(orders.status, [...PURCHASE_STATUSES]),
      ),
    )
    .where(
      and(
        eq(users.role, "customer"),
        term
          ? or(ilike(users.name, `%${term}%`), ilike(users.email, `%${term}%`))
          : undefined,
      ),
    )
    .groupBy(
      users.id,
      users.name,
      users.email,
      users.role,
      users.createdAt,
    )
    .orderBy(desc(users.createdAt), desc(users.id))
    .limit(boundedLimit)
    .offset(boundedOffset);
}

/**
 * A single customer profile with every order (any status) and per-order item
 * counts. `totalSpent` and `orderCount` count only completed purchases.
 * Returns null when the id matches no user.
 */
export async function getAdminCustomerDetail(
  executor: DbExecutor = db,
  userId: string,
): Promise<AdminCustomerDetail | null> {
  const [user] = await executor
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      emailVerified: users.emailVerified,
      role: users.role,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(and(eq(users.id, userId), eq(users.role, "customer")))
    .limit(1);

  if (!user) {
    return null;
  }

  const orderRows = await executor
    .select({
      orderNumber: orders.order_number,
      status: orders.status,
      total: orders.total,
      createdAt: orders.created_at,
      itemCount: sql<number>`coalesce(sum(${orderItems.quantity}), 0)::int`,
    })
    .from(orders)
    .leftJoin(orderItems, eq(orderItems.order_id, orders.id))
    .where(eq(orders.user_id, userId))
    .groupBy(
      orders.id,
      orders.order_number,
      orders.status,
      orders.total,
      orders.created_at,
    )
    .orderBy(desc(orders.created_at), desc(orders.order_number));

  let totalSpent = 0;
  let orderCount = 0;
  for (const order of orderRows) {
    if (PURCHASE_STATUS_SET.has(order.status)) {
      totalSpent += order.total;
      orderCount += 1;
    }
  }

  return {
    ...user,
    orders: orderRows,
    totalSpent,
    orderCount,
  };
}
