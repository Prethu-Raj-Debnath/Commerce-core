import type { Metadata } from "next";
import Link from "next/link";

import { AdminForbidden } from "@/components/admin/admin-forbidden";
import { authorizeAdminPage } from "@/lib/auth/server";
import { siteConfig } from "@/lib/config/site";
import { formatPrice } from "@/lib/utils";
import {
  getAdminDashboardMetrics,
  type AdminDashboardMetrics,
} from "@/modules/admin/services/dashboard-service";

export const metadata: Metadata = {
  title: "Dashboard | Commerce-Core Admin",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

const placedFormatter = new Intl.DateTimeFormat(siteConfig.currency.locale, {
  dateStyle: "medium",
});

const STATUS_LABELS: Record<string, string> = {
  pending: "Pending",
  paid: "Paid",
  shipped: "Shipped",
  delivered: "Delivered",
  cancelled: "Cancelled",
};

const STATUS_STYLES: Record<string, string> = {
  pending: "bg-amber-100 text-amber-800",
  paid: "bg-emerald-100 text-emerald-800",
  shipped: "bg-sky-100 text-sky-800",
  delivered: "bg-green-100 text-green-800",
  cancelled: "bg-rose-100 text-rose-800",
};

type MetricCardValue = {
  label: string;
  value: string | number;
};

function MetricCard({ label, value }: MetricCardValue) {
  return (
    <div className="rounded-lg border bg-card p-4 shadow-sm">
      <p className="text-sm font-medium text-muted-foreground">{label}</p>
      <p className="mt-2 text-2xl font-semibold tabular-nums tracking-tight text-foreground">
        {value}
      </p>
    </div>
  );
}

function MetricGroup({
  id,
  title,
  cards,
}: {
  id: string;
  title: string;
  cards: MetricCardValue[];
}) {
  return (
    <section aria-labelledby={`${id}-heading`} className="space-y-3">
      <h2
        id={`${id}-heading`}
        className="text-lg font-semibold tracking-tight text-foreground"
      >
        {title}
      </h2>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map((card) => (
          <MetricCard key={card.label} label={card.label} value={card.value} />
        ))}
      </div>
    </section>
  );
}

function formatAverageOrderValue(value: number | null): string {
  return value === null ? "—" : formatPrice(value);
}

function StatusBadge({ status }: { status: string }) {
  const styles = STATUS_STYLES[status] ?? "bg-muted text-muted-foreground";

  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${styles}`}
    >
      {STATUS_LABELS[status] ?? status}
    </span>
  );
}

function LowStockSection({
  variants,
  total,
}: {
  variants: AdminDashboardMetrics["lowStockVariants"];
  total: number;
}) {
  return (
    <section aria-labelledby="low-stock-heading" className="space-y-3">
      <div className="flex items-center justify-between gap-4">
        <h2
          id="low-stock-heading"
          className="text-lg font-semibold tracking-tight text-foreground"
        >
          Low-Stock Inventory
        </h2>
        <Link
          href="/admin/inventory"
          className="text-sm font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          View inventory
        </Link>
      </div>

      {variants.length === 0 ? (
        <p className="rounded-lg border bg-card p-6 text-sm text-muted-foreground">
          All stock levels are healthy.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border bg-card shadow-sm">
          <table className="w-full text-left text-sm">
            <thead className="border-b bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th scope="col" className="px-4 py-3 font-medium">
                  SKU
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  Product
                </th>
                <th scope="col" className="px-4 py-3 text-right font-medium">
                  Quantity / Threshold
                </th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {variants.map((variant) => (
                <tr key={variant.variantId}>
                  <td className="px-4 py-3 font-mono text-xs text-foreground">
                    {variant.sku}
                  </td>
                  <td className="px-4 py-3 text-foreground">
                    {variant.productName}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums text-foreground">
                    <span className="font-medium">{variant.quantity}</span>
                    <span className="text-muted-foreground">
                      {" "}
                      / {variant.lowStockThreshold}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {total > variants.length && (
        <p className="text-sm text-muted-foreground">
          Showing {variants.length} of {total}.{" "}
          <Link
            href="/admin/inventory?lowStock=true"
            className="font-medium underline-offset-4 hover:text-foreground hover:underline"
          >
            View all low-stock variants
          </Link>
        </p>
      )}
    </section>
  );
}

function RecentOrdersSection({
  orders,
}: {
  orders: AdminDashboardMetrics["recentOrders"];
}) {
  return (
    <section aria-labelledby="recent-orders-heading" className="space-y-3">
      <div className="flex items-center justify-between gap-4">
        <h2
          id="recent-orders-heading"
          className="text-lg font-semibold tracking-tight text-foreground"
        >
          Recent Orders
        </h2>
        <Link
          href="/admin/orders"
          className="text-sm font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          View all orders
        </Link>
      </div>

      {orders.length === 0 ? (
        <p className="rounded-lg border bg-card p-6 text-sm text-muted-foreground">
          No orders yet.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border bg-card shadow-sm">
          <table className="w-full text-left text-sm">
            <thead className="border-b bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th scope="col" className="px-4 py-3 font-medium">
                  Order
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  Customer
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  Status
                </th>
                <th scope="col" className="px-4 py-3 text-right font-medium">
                  Total
                </th>
                <th scope="col" className="px-4 py-3 text-right font-medium">
                  Date
                </th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {orders.map((order) => (
                <tr key={order.orderNumber}>
                  <td className="px-4 py-3 font-medium tabular-nums text-foreground">
                    <Link
                      href={`/admin/orders/${order.orderNumber}`}
                      className="underline-offset-4 hover:underline"
                    >
                      #ORD-{order.orderNumber}
                    </Link>
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">
                    {order.email}
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge status={order.status} />
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums text-foreground">
                    {formatPrice(order.total)}
                  </td>
                  <td className="px-4 py-3 text-right text-muted-foreground">
                    {placedFormatter.format(order.createdAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/**
 * Admin dashboard overview (DEC-040, DEC-048).
 *
 * Guarded independently by `authorizeAdminPage` to prevent concurrent child
 * query execution when unauthorized (DEC-040). Reads metrics directly from the
 * admin service, following DEC-030/DEC-040 for Server Component reads.
 */
export default async function AdminDashboardPage() {
  const auth = await authorizeAdminPage("/admin");

  if (!auth.authorized) {
    return <AdminForbidden />;
  }

  const metrics = await getAdminDashboardMetrics();

  const salesCards: MetricCardValue[] = [
    {
      label: "Revenue (incl. shipping) — Last 7 days",
      value: formatPrice(metrics.sales.last7Days.revenue),
    },
    {
      label: "Orders — Last 7 days",
      value: metrics.sales.last7Days.orderCount,
    },
    {
      label: "Average Order Value — Last 7 days",
      value: formatAverageOrderValue(metrics.sales.last7Days.averageOrderValue),
    },
    {
      label: "Revenue (incl. shipping) — Last 30 days",
      value: formatPrice(metrics.sales.last30Days.revenue),
    },
    {
      label: "Orders — Last 30 days",
      value: metrics.sales.last30Days.orderCount,
    },
    {
      label: "Average Order Value — Last 30 days",
      value: formatAverageOrderValue(metrics.sales.last30Days.averageOrderValue),
    },
    {
      label: "Total Paid Revenue (incl. shipping)",
      value: formatPrice(metrics.sales.allTime.revenue),
    },
    {
      label: "Orders — All time",
      value: metrics.sales.allTime.orderCount,
    },
    {
      label: "Average Order Value — All time",
      value: formatAverageOrderValue(metrics.sales.allTime.averageOrderValue),
    },
  ];

  const orderCards: MetricCardValue[] = [
    { label: "Total Orders", value: metrics.totalOrderCount },
    { label: "Pending Orders", value: metrics.statusCounts.pending },
    {
      label: "Paid / Awaiting Shipment",
      value: metrics.statusCounts.paid,
    },
    { label: "Shipped", value: metrics.statusCounts.shipped },
    { label: "Delivered", value: metrics.statusCounts.delivered },
  ];

  const customerCards: MetricCardValue[] = [
    { label: "Total Customers", value: metrics.customers.total },
    {
      label: "New Customers (7 days)",
      value: metrics.customers.newLast7Days,
    },
    {
      label: "New Customers (30 days)",
      value: metrics.customers.newLast30Days,
    },
  ];

  const catalogCards: MetricCardValue[] = [
    { label: "Total Products", value: metrics.catalog.total },
    { label: "Published Products", value: metrics.catalog.published },
    { label: "Draft Products", value: metrics.catalog.draft },
    { label: "Disabled Products", value: metrics.catalog.disabled },
  ];

  return (
    <div className="space-y-8">
      <header>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">
          Admin Dashboard
        </h1>
        <p className="text-sm text-muted-foreground">
          Welcome to the Commerce-Core administration panel.
        </p>
      </header>

      <MetricGroup id="sales" title="Sales" cards={salesCards} />
      <MetricGroup id="orders" title="Orders" cards={orderCards} />
      <MetricGroup id="customers" title="Customers" cards={customerCards} />
      <MetricGroup id="catalog" title="Catalog" cards={catalogCards} />

      <LowStockSection
        variants={metrics.lowStockVariants}
        total={metrics.lowStockTotal}
      />
      <RecentOrdersSection orders={metrics.recentOrders} />
    </div>
  );
}
