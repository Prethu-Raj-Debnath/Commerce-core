/**
 * Admin dashboard read service (DEC-030, DEC-040).
 *
 * Admin Server Components call this directly for reads; it performs no
 * authorization. Every admin page guards with `authorizeAdminPage` before
 * calling it, so no admin query runs for an unauthorized visitor.
 */
import { asc, desc, eq, sql } from "drizzle-orm";

import { db } from "@/lib/db/client";
import { inventory, orders, products, variants } from "@/lib/db/schema";
import type { DbExecutor } from "@/lib/db/types";

export type AdminDashboardMetrics = {
  totalPaidRevenue: number;
  totalOrderCount: number;
  statusCounts: {
    pending: number;
    paid: number;
    shipped: number;
    delivered: number;
    cancelled: number;
  };
  lowStockVariants: {
    variantId: string;
    sku: string;
    productName: string;
    quantity: number;
    lowStockThreshold: number;
  }[];
  recentOrders: {
    orderNumber: number;
    email: string;
    status: string;
    total: number;
    createdAt: Date;
  }[];
};

const LOW_STOCK_LIMIT = 10;
const RECENT_ORDER_LIMIT = 10;

/**
 * Aggregate the overview metrics for `/admin` in three queries: order totals,
 * low-stock inventory, and the newest orders. Revenue counts only paid,
 * shipped, and delivered orders; pending and cancelled rows are payment
 * attempts, not sales.
 */
export async function getAdminDashboardMetrics(
  executor: DbExecutor = db,
): Promise<AdminDashboardMetrics> {
  const [orderStats] = await executor
    .select({
      totalOrderCount: sql<number>`count(*)::int`,
      totalPaidRevenue: sql<number>`coalesce(sum(case when ${orders.status} in ('paid', 'shipped', 'delivered') then ${orders.total} else 0 end), 0)::int`,
      pending: sql<number>`count(*) filter (where ${orders.status} = 'pending')::int`,
      paid: sql<number>`count(*) filter (where ${orders.status} = 'paid')::int`,
      shipped: sql<number>`count(*) filter (where ${orders.status} = 'shipped')::int`,
      delivered: sql<number>`count(*) filter (where ${orders.status} = 'delivered')::int`,
      cancelled: sql<number>`count(*) filter (where ${orders.status} = 'cancelled')::int`,
    })
    .from(orders);

  const lowStockVariants = await executor
    .select({
      variantId: inventory.variant_id,
      sku: variants.sku,
      productName: products.name,
      quantity: inventory.quantity,
      lowStockThreshold: inventory.low_stock_threshold,
    })
    .from(inventory)
    .innerJoin(variants, eq(inventory.variant_id, variants.id))
    .innerJoin(products, eq(variants.product_id, products.id))
    .where(sql`${inventory.quantity} <= ${inventory.low_stock_threshold}`)
    .orderBy(asc(inventory.quantity), asc(variants.sku))
    .limit(LOW_STOCK_LIMIT);

  const recentOrders = await executor
    .select({
      orderNumber: orders.order_number,
      email: orders.email,
      status: orders.status,
      total: orders.total,
      createdAt: orders.created_at,
    })
    .from(orders)
    .orderBy(desc(orders.created_at), desc(orders.order_number))
    .limit(RECENT_ORDER_LIMIT);

  return {
    totalPaidRevenue: orderStats?.totalPaidRevenue ?? 0,
    totalOrderCount: orderStats?.totalOrderCount ?? 0,
    statusCounts: {
      pending: orderStats?.pending ?? 0,
      paid: orderStats?.paid ?? 0,
      shipped: orderStats?.shipped ?? 0,
      delivered: orderStats?.delivered ?? 0,
      cancelled: orderStats?.cancelled ?? 0,
    },
    lowStockVariants,
    recentOrders,
  };
}
