/**
 * Admin dashboard read service (DEC-030, DEC-040, DEC-048).
 *
 * Admin Server Components call this directly for reads; it performs no
 * authorization. Every admin page guards with `authorizeAdminPage` before
 * calling it, so no admin query runs for an unauthorized visitor.
 */
import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";

import { db } from "@/lib/db/client";
import {
  inventory,
  orders,
  products,
  users,
  variants,
} from "@/lib/db/schema";
import type { DbExecutor } from "@/lib/db/types";
import { purchasableCondition } from "@/modules/catalog/queries";

export type SalesWindowMetrics = {
  revenue: number;
  orderCount: number;
  averageOrderValue: number | null;
};

export type RevenueSeriesPoint = {
  daysAgo: number;
  revenue: number;
  orderCount: number;
};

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
  sales: {
    last7Days: SalesWindowMetrics;
    last30Days: SalesWindowMetrics;
    allTime: SalesWindowMetrics;
  };
  revenueSeries: RevenueSeriesPoint[];
  customers: {
    total: number;
    newLast7Days: number;
    newLast30Days: number;
  };
  catalog: {
    total: number;
    published: number;
    draft: number;
    disabled: number;
  };
  lowStockVariants: {
    variantId: string;
    sku: string;
    productName: string;
    quantity: number;
    lowStockThreshold: number;
  }[];
  /** Every variant matching the low-stock rule, not just the capped list. */
  lowStockTotal: number;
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

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * AOV is `revenue / orderCount` in minor units. It can be fractional (e.g.
 * 1001 / 2); it is never negative and never a division by zero. The UI
 * formats it with the shared money helper.
 */
function toSalesWindow(
  revenue: number,
  orderCount: number,
): SalesWindowMetrics {
  return {
    revenue,
    orderCount,
    averageOrderValue: orderCount === 0 ? null : revenue / orderCount,
  };
}

/**
 * Aggregate the overview metrics for `/admin`.
 *
 * Order-based numbers (existing totals plus the three sales windows) come from
 * one aggregate query: Neon round trips are expensive, so the windows are
 * expressed as FILTER clauses rather than separate queries. Low-stock
 * inventory and recent orders remain separate read queries.
 *
 * The 14-day revenue series is one additional aggregate query using rolling
 * 24-hour buckets counted back from `now` (daysAgo 0 = the last 24 hours).
 * Missing buckets are filled with zeros in TypeScript. No calendar bucketing
 * or timezone logic is involved (DEC-048).
 *
 * `now` is injectable so tests can pin the rolling windows and revenue series.
 */
export async function getAdminDashboardMetrics(
  executor: DbExecutor = db,
  now: Date = new Date(),
): Promise<AdminDashboardMetrics> {
  const sevenDaysAgo = new Date(now.getTime() - 7 * DAY_MS);
  const thirtyDaysAgo = new Date(now.getTime() - 30 * DAY_MS);
  const fourteenDaysAgo = new Date(now.getTime() - 14 * DAY_MS);

  const [orderStats] = await executor
    .select({
      totalOrderCount: sql<number>`count(*)::int`,
      totalPaidRevenue: sql<string>`coalesce(sum(case when ${orders.status} in ('paid', 'shipped', 'delivered') then ${orders.total} else 0 end), 0)::bigint`.mapWith(
        Number,
      ),
      pending: sql<number>`count(*) filter (where ${orders.status} = 'pending')::int`,
      paid: sql<number>`count(*) filter (where ${orders.status} = 'paid')::int`,
      shipped: sql<number>`count(*) filter (where ${orders.status} = 'shipped')::int`,
      delivered: sql<number>`count(*) filter (where ${orders.status} = 'delivered')::int`,
      cancelled: sql<number>`count(*) filter (where ${orders.status} = 'cancelled')::int`,
      revenueLast7Days: sql<string>`coalesce(sum(${orders.total}) filter (where ${orders.status} in ('paid', 'shipped', 'delivered') and ${orders.paid_at} >= ${sevenDaysAgo}), 0)::bigint`.mapWith(
        Number,
      ),
      ordersLast7Days: sql<number>`count(*) filter (where ${orders.status} in ('paid', 'shipped', 'delivered') and ${orders.paid_at} >= ${sevenDaysAgo})::int`,
      revenueLast30Days: sql<string>`coalesce(sum(${orders.total}) filter (where ${orders.status} in ('paid', 'shipped', 'delivered') and ${orders.paid_at} >= ${thirtyDaysAgo}), 0)::bigint`.mapWith(
        Number,
      ),
      ordersLast30Days: sql<number>`count(*) filter (where ${orders.status} in ('paid', 'shipped', 'delivered') and ${orders.paid_at} >= ${thirtyDaysAgo})::int`,
      revenueAllTime: sql<string>`coalesce(sum(${orders.total}) filter (where ${orders.status} in ('paid', 'shipped', 'delivered') and ${orders.paid_at} is not null), 0)::bigint`.mapWith(
        Number,
      ),
      ordersAllTime: sql<number>`count(*) filter (where ${orders.status} in ('paid', 'shipped', 'delivered') and ${orders.paid_at} is not null)::int`,
    })
    .from(orders);

  // Rolling 24-hour buckets counted back from `now`: daysAgo 0 is the last 24
  // hours and daysAgo 13 the oldest retained bucket. Strict `>` on
  // `fourteenDaysAgo` prevents `now - paid_at == 14 days` from landing in
  // bucket 14 (which is outside 0..13). Deliberately no calendar or timezone
  // logic (DEC-048).
  const revenueBucket = sql<number>`floor(extract(epoch from (${now} - ${orders.paid_at})) / 86400)::int`;

  const revenueRows = await executor
    .select({
      daysAgo: revenueBucket,
      revenue: sql<string>`coalesce(sum(${orders.total}), 0)::bigint`.mapWith(
        Number,
      ),
      orderCount: sql<number>`count(*)::int`,
    })
    .from(orders)
    .where(
      and(
        sql`${orders.status} in ('paid', 'shipped', 'delivered')`,
        sql`${orders.paid_at} is not null`,
        sql`${orders.paid_at} > ${fourteenDaysAgo}`,
        sql`${orders.paid_at} <= ${now}`,
      ),
    )
    .groupBy(sql`1`);

  const revenueByDaysAgo = new Map(
    revenueRows.map((row) => [row.daysAgo, row]),
  );

  // Fill missing buckets so the series is always exactly 14 points, oldest
  // first. Both arrays are ordered so the UI can render left to right.
  const revenueSeries: RevenueSeriesPoint[] = Array.from(
    { length: 14 },
    (_, index) => {
      const daysAgo = 13 - index;
      const row = revenueByDaysAgo.get(daysAgo);

      return {
        daysAgo,
        revenue: row?.revenue ?? 0,
        orderCount: row?.orderCount ?? 0,
      };
    },
  );

  const [customerStats] = await executor
    .select({
      total: sql<number>`count(*) filter (where ${users.role} = 'customer')::int`,
      newLast7Days: sql<number>`count(*) filter (where ${users.role} = 'customer' and ${users.createdAt} >= ${sevenDaysAgo})::int`,
      newLast30Days: sql<number>`count(*) filter (where ${users.role} = 'customer' and ${users.createdAt} >= ${thirtyDaysAgo})::int`,
    })
    .from(users);

  const [catalogStats] = await executor
    .select({
      total: sql<number>`count(*)::int`,
      published: sql<number>`count(*) filter (where ${products.status} = 'published')::int`,
      draft: sql<number>`count(*) filter (where ${products.status} = 'draft')::int`,
      disabled: sql<number>`count(*) filter (where ${products.is_disabled})::int`,
    })
    .from(products)
    .where(isNull(products.deleted_at));

  // Low stock = purchasable variants whose available quantity is at or below
  // their threshold. Starts from `variants` and LEFT JOINs `inventory`: rows
  // are created lazily, so a variant with no row is stock 0 / threshold 0 and
  // must still be listed (same rule as listAdminInventory). `quantity` is
  // already net of reservations (DEC-032).
  const stockQuantity = sql<number>`coalesce(${inventory.quantity}, 0)`;
  const stockThreshold = sql<number>`coalesce(${inventory.low_stock_threshold}, 0)`;

  const lowStockRows = await executor
    .select({
      variantId: variants.id,
      sku: variants.sku,
      productName: products.name,
      quantity: stockQuantity,
      lowStockThreshold: stockThreshold,
      // Window functions run before LIMIT, so this is the uncapped total.
      total: sql<number>`(count(*) over ())::int`,
    })
    .from(variants)
    .innerJoin(products, eq(variants.product_id, products.id))
    .leftJoin(inventory, eq(inventory.variant_id, variants.id))
    .where(and(purchasableCondition(), sql`${stockQuantity} <= ${stockThreshold}`))
    .orderBy(asc(stockQuantity), asc(variants.sku))
    .limit(LOW_STOCK_LIMIT);

  const lowStockTotal = lowStockRows[0]?.total ?? 0;
  const lowStockVariants = lowStockRows.map((row) => ({
    variantId: row.variantId,
    sku: row.sku,
    productName: row.productName,
    quantity: row.quantity,
    lowStockThreshold: row.lowStockThreshold,
  }));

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
    sales: {
      last7Days: toSalesWindow(
        orderStats?.revenueLast7Days ?? 0,
        orderStats?.ordersLast7Days ?? 0,
      ),
      last30Days: toSalesWindow(
        orderStats?.revenueLast30Days ?? 0,
        orderStats?.ordersLast30Days ?? 0,
      ),
      allTime: toSalesWindow(
        orderStats?.revenueAllTime ?? 0,
        orderStats?.ordersAllTime ?? 0,
      ),
    },
    revenueSeries,
    customers: {
      total: customerStats?.total ?? 0,
      newLast7Days: customerStats?.newLast7Days ?? 0,
      newLast30Days: customerStats?.newLast30Days ?? 0,
    },
    catalog: {
      total: catalogStats?.total ?? 0,
      published: catalogStats?.published ?? 0,
      draft: catalogStats?.draft ?? 0,
      disabled: catalogStats?.disabled ?? 0,
    },
    lowStockVariants,
    lowStockTotal,
    recentOrders,
  };
}