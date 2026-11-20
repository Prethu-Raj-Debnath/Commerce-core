import type { Metadata } from "next";
import Link from "next/link";

import { AdminForbidden } from "@/components/admin/admin-forbidden";
import { PageHeader } from "@/components/admin/page-header";
import { RevenueChart } from "@/components/admin/revenue-chart";
import { OrderStatusBadge, StatusBadge } from "@/components/admin/status-badge";
import { authorizeAdminPage } from "@/lib/auth/server";
import { siteConfig } from "@/lib/config/site";
import { formatPrice } from "@/lib/utils";
import {
  getAdminDashboardMetrics,
  type AdminDashboardMetrics,
} from "@/modules/admin/services/dashboard-service";
import { ORDER_STATUSES } from "@/modules/admin/services/order-admin-service";

export const metadata: Metadata = {
  title: "Dashboard | Commerce-Core Admin",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

const placedFormatter = new Intl.DateTimeFormat(siteConfig.currency.locale, {
  dateStyle: "medium",
  timeZone: siteConfig.timeZone,
});

type MetricCardProps = {
  label: string;
  value: string | number;
  hint?: string;
  href?: string;
};

function MetricCard({ label, value, hint, href }: MetricCardProps) {
  const body = (
    <>
      <p className="text-sm font-medium text-muted-foreground">{label}</p>
      <p className="mt-2 text-xl font-semibold tabular-nums tracking-tight text-foreground sm:text-2xl">
        {value}
      </p>
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </>
  );

  if (href) {
    return (
      <Link
        href={href}
        className="rounded-lg border bg-card p-4 shadow-sm outline-none transition-colors hover:bg-muted/50 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        {body}
      </Link>
    );
  }

  return <div className="rounded-lg border bg-card p-4 shadow-sm">{body}</div>;
}

function formatAverageOrderValue(value: number | null): string {
  return value === null ? "—" : formatPrice(value);
}

function SummaryRow({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex justify-between py-1.5 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-medium tabular-nums text-foreground">{value}</dd>
    </div>
  );
}

function OrdersByStatusSection({
  counts,
  total,
}: {
  counts: AdminDashboardMetrics["statusCounts"];
  total: number;
}) {
  return (
    <section aria-labelledby="orders-by-status-heading" className="space-y-3">
      <h2
        id="orders-by-status-heading"
        className="text-lg font-semibold tracking-tight text-foreground"
      >
        Orders by status
      </h2>
      <div className="rounded-lg border bg-card shadow-sm">
        <ul className="divide-y">
          {ORDER_STATUSES.map((value) => (
            <li
              key={value}
              className="flex items-center justify-between px-4 py-3"
            >
              <Link
                href={`/admin/orders?status=${value}`}
                className="underline-offset-4 hover:underline"
              >
                <OrderStatusBadge status={value} />
              </Link>
              <span className="font-medium tabular-nums text-foreground">
                {counts[value]}
              </span>
            </li>
          ))}
        </ul>
        <div className="border-t bg-muted/30 px-4 py-3 text-sm">
          <div className="flex items-center justify-between">
            <span className="font-medium text-foreground">All orders</span>
            <span className="font-medium tabular-nums text-foreground">
              {total}
            </span>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Includes pending and cancelled orders.
          </p>
        </div>
      </div>
    </section>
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
          Low-stock inventory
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
        <div className="rounded-lg border bg-card shadow-sm">
          <ul className="divide-y">
            {variants.map((variant) => {
              const outOfStock = variant.quantity <= 0;

              return (
                <li
                  key={variant.variantId}
                  className="flex justify-between gap-3 px-4 py-3"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-foreground">
                      {variant.productName}
                    </p>
                    <p className="font-mono text-xs text-muted-foreground">
                      {variant.sku}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="tabular-nums text-foreground">
                      <span className="font-medium">{variant.quantity}</span>
                      <span className="text-muted-foreground">
                        {" "}
                        / {variant.lowStockThreshold}
                      </span>
                    </p>
                    <div className="mt-1">
                      <StatusBadge tone={outOfStock ? "danger" : "warning"}>
                        {outOfStock ? "Out of stock" : "Low stock"}
                      </StatusBadge>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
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
        <>
          <ul className="divide-y rounded-lg border bg-card shadow-sm sm:hidden">
            {orders.map((order) => (
              <li key={order.orderNumber} className="px-4 py-3">
                <div className="flex items-center justify-between gap-3">
                  <Link
                    href={`/admin/orders/${order.orderNumber}`}
                    className="font-medium tabular-nums text-foreground underline-offset-4 hover:underline"
                  >
                    ORD-{order.orderNumber}
                  </Link>
                  <OrderStatusBadge status={order.status} />
                </div>
                <p className="mt-1 truncate text-sm text-muted-foreground">
                  {order.email}
                </p>
                <div className="mt-1 flex items-center justify-between gap-3">
                  <span className="text-xs text-muted-foreground">
                    {placedFormatter.format(order.createdAt)}
                  </span>
                  <span className="font-medium tabular-nums text-foreground">
                    {formatPrice(order.total)}
                  </span>
                </div>
              </li>
            ))}
          </ul>

          <div className="hidden overflow-x-auto rounded-lg border bg-card shadow-sm sm:block">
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
                        ORD-{order.orderNumber}
                      </Link>
                    </td>
                    <td className="max-w-[16rem] truncate px-4 py-3 text-muted-foreground">
                      {order.email}
                    </td>
                    <td className="px-4 py-3">
                      <OrderStatusBadge status={order.status} />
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
        </>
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

  return (
    <div className="space-y-8">
      <PageHeader
        title="Dashboard"
        description="Overview of your store. Sales figures cover paid, shipped and delivered orders."
      />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <MetricCard
          label="Revenue · 30 days"
          value={formatPrice(metrics.sales.last30Days.revenue)}
          hint={`All time: ${formatPrice(metrics.sales.allTime.revenue)}`}
        />
        <MetricCard
          label="Paid orders · 30 days"
          value={metrics.sales.last30Days.orderCount}
          hint="Includes shipped and delivered"
        />
        <MetricCard
          label="Average order · 30 days"
          value={formatAverageOrderValue(
            metrics.sales.last30Days.averageOrderValue,
          )}
          hint="Revenue includes shipping"
        />
        <MetricCard
          label="Orders to ship"
          value={metrics.statusCounts.paid}
          hint="Paid, awaiting shipment"
          href="/admin/orders?status=paid"
        />
      </div>

      <RevenueChart series={metrics.revenueSeries} />

      <div className="grid gap-6 lg:grid-cols-2">
        <OrdersByStatusSection
          counts={metrics.statusCounts}
          total={metrics.totalOrderCount}
        />
        <LowStockSection
          variants={metrics.lowStockVariants}
          total={metrics.lowStockTotal}
        />
      </div>

      <RecentOrdersSection orders={metrics.recentOrders} />

      <div className="grid gap-4 sm:grid-cols-2">
        <section className="rounded-lg border bg-card p-4 shadow-sm">
          <h2 className="text-lg font-semibold tracking-tight text-foreground">
            Customers
          </h2>
          <dl className="mt-2">
            <SummaryRow label="Total" value={metrics.customers.total} />
            <SummaryRow
              label="New in 7 days"
              value={metrics.customers.newLast7Days}
            />
            <SummaryRow
              label="New in 30 days"
              value={metrics.customers.newLast30Days}
            />
          </dl>
        </section>
        <section className="rounded-lg border bg-card p-4 shadow-sm">
          <h2 className="text-lg font-semibold tracking-tight text-foreground">
            Catalog
          </h2>
          <dl className="mt-2">
            <SummaryRow label="Total products" value={metrics.catalog.total} />
            <SummaryRow label="Published" value={metrics.catalog.published} />
            <SummaryRow label="Draft" value={metrics.catalog.draft} />
            <SummaryRow label="Disabled" value={metrics.catalog.disabled} />
          </dl>
        </section>
      </div>
    </div>
  );
}
