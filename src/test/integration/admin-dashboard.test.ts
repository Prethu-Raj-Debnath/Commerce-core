import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { getSession } = vi.hoisted(() => ({ getSession: vi.fn() }));

vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
}));

vi.mock("@/lib/auth", () => ({
  auth: { api: { getSession } },
}));

import AdminDashboardPage from "@/app/(admin)/admin/page";
import { db } from "@/lib/db/client";
import {
  inventory,
  orders,
  products,
  users,
  variants,
} from "@/lib/db/schema";
import { formatPrice } from "@/lib/utils";
import { getAdminDashboardMetrics } from "@/modules/admin/services/dashboard-service";
import { resetDatabase } from "@/test/db";

beforeEach(async () => {
  getSession.mockReset();
  getSession.mockResolvedValue(null);
  await resetDatabase();
});

type OrderStatus = (typeof orders.$inferSelect)["status"];

let sequence = 0;

async function makeVariant(
  options: {
    quantity?: number;
    lowStockThreshold?: number;
    sku?: string;
    productName?: string;
  } = {},
) {
  const label = `dash${++sequence}`;
  const [product] = await db
    .insert(products)
    .values({
      name: options.productName ?? `Dashboard Product ${label}`,
      slug: `dashboard-product-${label}`,
      status: "published",
    })
    .returning();

  const [variant] = await db
    .insert(variants)
    .values({
      product_id: product.id,
      sku: options.sku ?? `DASH-${label}`,
      price: 1000,
    })
    .returning();

  const [stock] = await db
    .insert(inventory)
    .values({
      variant_id: variant.id,
      quantity: options.quantity ?? 50,
      low_stock_threshold: options.lowStockThreshold ?? 5,
    })
    .returning();

  return { product, variant, stock };
}

async function insertOrder(
  options: {
    status: OrderStatus;
    total?: number;
    subtotal?: number;
    shippingTotal?: number;
    email?: string;
    createdAt?: Date;
    paidAt?: Date;
  },
) {
  const label = `dash-order-${++sequence}`;
  const subtotal = options.subtotal ?? options.total ?? 1000;
  const shippingTotal = options.shippingTotal ?? 0;
  const total = options.total ?? subtotal + shippingTotal;
  const moneyCollected =
    options.status === "paid" ||
    options.status === "shipped" ||
    options.status === "delivered";
  // Money-collected orders always carry paid_at in the real application
  // (markOrderPaid sets status and paid_at atomically).
  const paidAt =
    options.paidAt ??
    (moneyCollected ? (options.createdAt ?? new Date()) : undefined);

  const [order] = await db
    .insert(orders)
    .values({
      email: options.email ?? `${label}@example.com`,
      status: options.status,
      subtotal,
      shipping_total: shippingTotal,
      total,
      shipping_name: "Dashboard Buyer",
      shipping_line1: "1 Admin Street",
      shipping_city: "London",
      shipping_postal_code: "SW1A 1AA",
      shipping_country: "GB",
      ...(paidAt ? { paid_at: paidAt } : {}),
      ...(options.createdAt ? { created_at: options.createdAt } : {}),
    })
    .returning({
      id: orders.id,
      orderNumber: orders.order_number,
      email: orders.email,
      status: orders.status,
      total: orders.total,
      createdAt: orders.created_at,
    });

  return order;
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

describe("getAdminDashboardMetrics — order aggregation", () => {
  it("sums revenue for paid, shipped, and delivered orders only", async () => {
    await insertOrder({ status: "pending", total: 1000 });
    await insertOrder({ status: "pending", total: 900 });
    await insertOrder({ status: "paid", total: 2500 });
    await insertOrder({ status: "shipped", total: 3000 });
    await insertOrder({ status: "delivered", total: 4000 });
    await insertOrder({ status: "delivered", total: 1500 });
    await insertOrder({ status: "cancelled", total: 500 });

    const metrics = await getAdminDashboardMetrics(db);

    expect(metrics.totalPaidRevenue).toBe(2500 + 3000 + 4000 + 1500);
    expect(metrics.totalOrderCount).toBe(7);
    expect(metrics.statusCounts).toEqual({
      pending: 2,
      paid: 1,
      shipped: 1,
      delivered: 2,
      cancelled: 1,
    });
  });

  it("returns zero metrics and empty lists for an empty store", async () => {
    const metrics = await getAdminDashboardMetrics(db);

    expect(metrics.totalPaidRevenue).toBe(0);
    expect(metrics.totalOrderCount).toBe(0);
    expect(metrics.statusCounts).toEqual({
      pending: 0,
      paid: 0,
      shipped: 0,
      delivered: 0,
      cancelled: 0,
    });
    expect(metrics.sales).toEqual({
      last7Days: { revenue: 0, orderCount: 0, averageOrderValue: null },
      last30Days: { revenue: 0, orderCount: 0, averageOrderValue: null },
      allTime: { revenue: 0, orderCount: 0, averageOrderValue: null },
    });
    expect(metrics.customers).toEqual({
      total: 0,
      newLast7Days: 0,
      newLast30Days: 0,
    });
    expect(metrics.catalog).toEqual({
      total: 0,
      published: 0,
      draft: 0,
      disabled: 0,
    });
    expect(metrics.lowStockVariants).toEqual([]);
    expect(metrics.recentOrders).toEqual([]);
  });
});

describe("getAdminDashboardMetrics — low-stock inventory", () => {
  it("includes variants at or below the threshold and maps the joined fields", async () => {
    const low = await makeVariant({
      quantity: 3,
      lowStockThreshold: 3,
      sku: "LOW-SKU-1",
      productName: "Low Stock Widget",
    });
    await makeVariant({
      quantity: 4,
      lowStockThreshold: 3,
      sku: "HEALTHY-SKU-1",
      productName: "Healthy Widget",
    });

    const metrics = await getAdminDashboardMetrics(db);

    expect(metrics.lowStockVariants).toEqual([
      {
        variantId: low.variant.id,
        sku: "LOW-SKU-1",
        productName: "Low Stock Widget",
        quantity: 3,
        lowStockThreshold: 3,
      },
    ]);
  });

  it("orders by quantity ascending and caps the list at 10 variants", async () => {
    for (let quantity = 1; quantity <= 12; quantity += 1) {
      await makeVariant({
        quantity,
        lowStockThreshold: 12,
        sku: `LOW-${String(quantity).padStart(2, "0")}`,
        productName: `Low Stock Product ${quantity}`,
      });
    }

    const metrics = await getAdminDashboardMetrics(db);

    expect(metrics.lowStockVariants).toHaveLength(10);
    expect(metrics.lowStockVariants.map((variant) => variant.quantity)).toEqual(
      [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
    );
  });
});

describe("getAdminDashboardMetrics — recent orders", () => {
  it("returns the 10 newest orders with their display fields", async () => {
    const created: Awaited<ReturnType<typeof insertOrder>>[] = [];
    const base = new Date("2026-01-01T12:00:00.000Z");

    for (let index = 0; index < 12; index += 1) {
      created.push(
        await insertOrder({
          status: index % 2 === 0 ? "paid" : "pending",
          total: 1000 + index,
          email: `recent-${index}@example.com`,
          createdAt: new Date(base.getTime() + index * 60_000),
        }),
      );
    }

    const metrics = await getAdminDashboardMetrics(db);
    const expected = created.slice(-10).reverse();

    expect(metrics.recentOrders).toHaveLength(10);
    expect(metrics.recentOrders.map((order) => order.orderNumber)).toEqual(
      expected.map((order) => order.orderNumber),
    );

    const newest = metrics.recentOrders[0];
    expect(newest).toEqual({
      orderNumber: expected[0].orderNumber,
      email: expected[0].email,
      status: expected[0].status,
      total: expected[0].total,
      createdAt: expected[0].createdAt,
    });
  });
});

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = new Date("2026-06-15T12:00:00.000Z");
const SEVEN_DAYS_AGO = new Date(NOW.getTime() - 7 * DAY_MS);
const THIRTY_DAYS_AGO = new Date(NOW.getTime() - 30 * DAY_MS);

describe("getAdminDashboardMetrics — sales windows", () => {
  it("uses rolling windows with inclusive cutoffs and excludes non-sales statuses", async () => {
    await insertOrder({
      status: "paid",
      subtotal: 1000,
      shippingTotal: 250,
      paidAt: new Date(NOW.getTime() - DAY_MS),
    });
    await insertOrder({
      status: "paid",
      subtotal: 2000,
      paidAt: SEVEN_DAYS_AGO,
    });
    await insertOrder({
      status: "shipped",
      subtotal: 3000,
      shippingTotal: 500,
      paidAt: new Date(SEVEN_DAYS_AGO.getTime() - 1),
    });
    await insertOrder({
      status: "delivered",
      subtotal: 4000,
      paidAt: THIRTY_DAYS_AGO,
    });
    await insertOrder({
      status: "paid",
      subtotal: 5000,
      paidAt: new Date(THIRTY_DAYS_AGO.getTime() - 1),
    });
    await insertOrder({ status: "pending", total: 9000 });
    await insertOrder({ status: "cancelled", total: 9000 });

    const metrics = await getAdminDashboardMetrics(db, NOW);

    // A (1250) + B (2000), boundary included.
    expect(metrics.sales.last7Days).toEqual({
      revenue: 3250,
      orderCount: 2,
      averageOrderValue: 1625,
    });
    // A + B + C (3500) + D (4000), boundary included.
    expect(metrics.sales.last30Days).toEqual({
      revenue: 10750,
      orderCount: 4,
      averageOrderValue: 2687.5,
    });
    // All money-collected orders, including the one outside both windows.
    expect(metrics.sales.allTime).toEqual({
      revenue: 15750,
      orderCount: 5,
      averageOrderValue: 3150,
    });

    // Existing metrics keep their original meaning and shape.
    expect(metrics.totalPaidRevenue).toBe(15750);
    expect(metrics.totalOrderCount).toBe(7);
    expect(metrics.statusCounts).toEqual({
      pending: 1,
      paid: 3,
      shipped: 1,
      delivered: 1,
      cancelled: 1,
    });
  });

  it("returns null average order value when a window has no sales", async () => {
    await insertOrder({ status: "pending", total: 9000 });
    await insertOrder({ status: "cancelled", total: 9000 });

    const metrics = await getAdminDashboardMetrics(db, NOW);

    expect(metrics.sales.last7Days).toEqual({
      revenue: 0,
      orderCount: 0,
      averageOrderValue: null,
    });
    expect(metrics.sales.last30Days).toEqual({
      revenue: 0,
      orderCount: 0,
      averageOrderValue: null,
    });
    expect(metrics.sales.allTime).toEqual({
      revenue: 0,
      orderCount: 0,
      averageOrderValue: null,
    });
  });

  it("includes shipping in revenue", async () => {
    await insertOrder({
      status: "paid",
      subtotal: 2500,
      shippingTotal: 500,
      paidAt: new Date(NOW.getTime() - DAY_MS),
    });

    const metrics = await getAdminDashboardMetrics(db, NOW);

    expect(metrics.sales.last7Days).toEqual({
      revenue: 3000,
      orderCount: 1,
      averageOrderValue: 3000,
    });
    expect(metrics.totalPaidRevenue).toBe(3000);
  });
});

describe("getAdminDashboardMetrics — 14-day revenue series", () => {
  it("returns 14 zero-filled points ordered oldest to newest for an empty store", async () => {
    const metrics = await getAdminDashboardMetrics(db, NOW);

    expect(metrics.revenueSeries).toHaveLength(14);
    expect(metrics.revenueSeries.map((point) => point.daysAgo)).toEqual([
      13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0,
    ]);
    expect(
      metrics.revenueSeries.every(
        (point) => point.revenue === 0 && point.orderCount === 0,
      ),
    ).toBe(true);
  });

  it("uses rolling 24-hour buckets and omits orders older than the window", async () => {
    await insertOrder({
      status: "paid",
      subtotal: 1000,
      paidAt: new Date(NOW.getTime() - 60 * 60 * 1000),
    });
    await insertOrder({
      status: "shipped",
      subtotal: 2000,
      paidAt: new Date(NOW.getTime() - 25 * 60 * 60 * 1000),
    });
    await insertOrder({
      status: "delivered",
      subtotal: 3000,
      paidAt: new Date(NOW.getTime() - 15 * DAY_MS),
    });

    const metrics = await getAdminDashboardMetrics(db, NOW);
    const byDaysAgo = new Map(
      metrics.revenueSeries.map((point) => [point.daysAgo, point]),
    );

    expect(byDaysAgo.get(0)).toEqual({
      daysAgo: 0,
      revenue: 1000,
      orderCount: 1,
    });
    expect(byDaysAgo.get(1)).toEqual({
      daysAgo: 1,
      revenue: 2000,
      orderCount: 1,
    });
    expect(
      metrics.revenueSeries.some((point) => point.revenue === 3000),
    ).toBe(false);
  });

  it("excludes pending and cancelled orders", async () => {
    const insideWindow = new Date(NOW.getTime() - 60 * 60 * 1000);
    await insertOrder({ status: "pending", total: 500, paidAt: insideWindow });
    await insertOrder({ status: "cancelled", total: 700, paidAt: insideWindow });
    await insertOrder({ status: "paid", total: 900, paidAt: insideWindow });

    const metrics = await getAdminDashboardMetrics(db, NOW);

    expect(metrics.revenueSeries[13]).toEqual({
      daysAgo: 0,
      revenue: 900,
      orderCount: 1,
    });
    expect(
      metrics.revenueSeries.reduce((sum, point) => sum + point.revenue, 0),
    ).toBe(900);
    expect(
      metrics.revenueSeries.reduce((sum, point) => sum + point.orderCount, 0),
    ).toBe(1);
  });

  it("matches last-30-day revenue minus orders older than 14 days", async () => {
    await insertOrder({
      status: "paid",
      subtotal: 1000,
      paidAt: new Date(NOW.getTime() - 2 * DAY_MS),
    });
    await insertOrder({
      status: "paid",
      subtotal: 2000,
      paidAt: new Date(NOW.getTime() - 20 * DAY_MS),
    });

    const metrics = await getAdminDashboardMetrics(db, NOW);
    const seriesRevenue = metrics.revenueSeries.reduce(
      (sum, point) => sum + point.revenue,
      0,
    );

    expect(metrics.sales.last30Days.revenue).toBe(3000);
    expect(seriesRevenue).toBe(metrics.sales.last30Days.revenue - 2000);
  });

  it("excludes exact 14-day boundary from bucket 14 and safely sums beyond int32 max (BUG-007)", async () => {
    const exactFourteenDaysAgo = new Date(NOW.getTime() - 14 * DAY_MS);
    const justInsideWindow = new Date(NOW.getTime() - 14 * DAY_MS + 1000);

    await insertOrder({
      status: "paid",
      subtotal: 9999,
      paidAt: exactFourteenDaysAgo,
    });
    // Two orders whose combined revenue exceeds Postgres int4 max (2,147,483,647)
    await insertOrder({
      status: "paid",
      subtotal: 1_500_000_000,
      paidAt: justInsideWindow,
    });
    await insertOrder({
      status: "paid",
      subtotal: 1_500_000_000,
      paidAt: new Date(NOW.getTime() - 1000),
    });

    const metrics = await getAdminDashboardMetrics(db, NOW);
    const seriesTotal = metrics.revenueSeries.reduce(
      (sum, point) => sum + point.revenue,
      0,
    );

    expect(seriesTotal).toBe(3_000_000_000);
    expect(metrics.totalPaidRevenue).toBe(3_000_009_999);
    expect(metrics.sales.allTime.revenue).toBe(3_000_009_999);
  });
});

describe("getAdminDashboardMetrics — customers", () => {
  it("counts non-admin customers and applies the same rolling windows", async () => {
    await db.insert(users).values([
      {
        name: "Customer One Day",
        email: "customer-1d@example.com",
        role: "customer",
        createdAt: new Date(NOW.getTime() - DAY_MS),
      },
      {
        name: "Customer At Seven Days",
        email: "customer-7d@example.com",
        role: "customer",
        createdAt: SEVEN_DAYS_AGO,
      },
      {
        name: "Customer Before Seven Days",
        email: "customer-7d-minus@example.com",
        role: "customer",
        createdAt: new Date(SEVEN_DAYS_AGO.getTime() - 1),
      },
      {
        name: "Customer At Thirty Days",
        email: "customer-30d@example.com",
        role: "customer",
        createdAt: THIRTY_DAYS_AGO,
      },
      {
        name: "Customer Before Thirty Days",
        email: "customer-30d-minus@example.com",
        role: "customer",
        createdAt: new Date(THIRTY_DAYS_AGO.getTime() - 1),
      },
      {
        name: "Admin One Day",
        email: "admin-1d@example.com",
        role: "admin",
        createdAt: new Date(NOW.getTime() - DAY_MS),
      },
    ]);

    const metrics = await getAdminDashboardMetrics(db, NOW);

    expect(metrics.customers).toEqual({
      total: 5,
      newLast7Days: 2,
      newLast30Days: 4,
    });
  });
});

describe("getAdminDashboardMetrics — catalog", () => {
  it("excludes soft-deleted products and treats disabled as an independent flag", async () => {
    await db.insert(products).values([
      {
        name: "Published Product",
        slug: "published-product",
        status: "published",
      },
      { name: "Draft Product", slug: "draft-product", status: "draft" },
      {
        name: "Disabled Published Product",
        slug: "disabled-published-product",
        status: "published",
        is_disabled: true,
      },
      {
        name: "Disabled Draft Product",
        slug: "disabled-draft-product",
        status: "draft",
        is_disabled: true,
      },
      {
        name: "Soft-Deleted Product",
        slug: "soft-deleted-product",
        deleted_at: new Date(NOW.getTime() - DAY_MS),
      },
    ]);

    const metrics = await getAdminDashboardMetrics(db, NOW);

    expect(metrics.catalog).toEqual({
      total: 4,
      published: 2,
      draft: 2,
      disabled: 2,
    });
  });
});

describe("AdminDashboardPage — admin rendering", () => {
  it("renders metric cards, low-stock inventory, and recent orders", async () => {
    const paid = await insertOrder({
      status: "paid",
      total: 12500,
      email: "buyer-paid@example.com",
    });
    await insertOrder({
      status: "shipped",
      total: 2500,
      email: "buyer-shipped@example.com",
    });
    await insertOrder({
      status: "pending",
      total: 800,
      email: "buyer-pending@example.com",
    });

    await makeVariant({
      quantity: 2,
      lowStockThreshold: 5,
      sku: "LOW-SKU-1",
      productName: "Low Stock Widget",
    });
    await makeVariant({
      quantity: 40,
      lowStockThreshold: 5,
      sku: "HEALTHY-SKU-1",
      productName: "Healthy Widget",
    });

    getSession.mockResolvedValue(adminSession());

    const html = renderToStaticMarkup(await AdminDashboardPage());

    expect(html).toContain("Dashboard");
    expect(html).toContain("Revenue · 30 days");
    expect(html).toContain(formatPrice(12500 + 2500));
    expect(html).toContain("All time");
    expect(html).toContain("Paid orders · 30 days");
    expect(html).toContain("Average order · 30 days");
    expect(html).toContain("Orders to ship");
    expect(html).toContain("Paid, awaiting shipment");

    expect(html).toContain("Revenue · last 14 days");
    expect(html).toContain("Each bar is a rolling 24-hour period.");
    expect(html).toContain("Orders by status");
    expect(html).toContain("Pending");
    expect(html).toContain("Shipped");
    expect(html).toContain("Delivered");
    expect(html).toContain("Cancelled");
    expect(html).toContain("All orders");
    expect(html).toContain("Includes pending and cancelled orders.");

    expect(html).toContain("Customers");
    expect(html).toContain("New in 7 days");
    expect(html).toContain("New in 30 days");
    expect(html).toContain("Catalog");
    expect(html).toContain("Total products");
    expect(html).toContain("Published");
    expect(html).toContain("Draft");
    expect(html).toContain("Disabled");

    expect(html).toContain("Low-stock inventory");
    expect(html).toContain("LOW-SKU-1");
    expect(html).toContain("Low Stock Widget");
    expect(html).not.toContain("Healthy Widget");
    expect(html).not.toContain("All stock levels are healthy.");

    expect(html).toContain("Recent Orders");
    expect(html).toContain(`ORD-${paid.orderNumber}`);
    expect(html).toContain("buyer-paid@example.com");
    expect(html).toContain(formatPrice(12500));
    expect(html).toContain('href="/admin/orders"');
    expect(html).toContain('href="/admin/inventory"');
  });

  it("shows the healthy-stock and empty-orders messages when there is nothing to flag", async () => {
    await makeVariant({
      quantity: 40,
      lowStockThreshold: 5,
      sku: "HEALTHY-SKU-1",
      productName: "Healthy Widget",
    });

    getSession.mockResolvedValue(adminSession());

    const html = renderToStaticMarkup(await AdminDashboardPage());

    expect(html).toContain("All stock levels are healthy.");
    expect(html).toContain("No orders yet.");
    expect(html).toContain("—");
  });
});

describe("AdminDashboardPage — authorization", () => {
  it("renders the 403 view and no metrics for authenticated non-admins", async () => {
    getSession.mockResolvedValue(customerSession());

    const html = renderToStaticMarkup(await AdminDashboardPage());

    expect(html).toContain("403 — Access Denied");
    expect(html).not.toContain("Total Paid Revenue");
    expect(html).not.toContain("Recent Orders");
  });

  it("redirects unauthenticated visitors to sign-in with /admin as the return path", async () => {
    getSession.mockResolvedValue(null);

    await expectRedirect(
      AdminDashboardPage(),
      "/sign-in?callbackUrl=%2Fadmin",
    );
  });
});
