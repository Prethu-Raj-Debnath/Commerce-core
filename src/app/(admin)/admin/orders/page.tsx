import type { Metadata } from "next";
import Link from "next/link";

import { AdminForbidden } from "@/components/admin/admin-forbidden";
import { authorizeAdminPage } from "@/lib/auth/server";
import { siteConfig } from "@/lib/config/site";
import { formatPrice } from "@/lib/utils";
import {
  isAdminOrderStatus,
  listAdminOrders,
  ORDER_STATUSES,
  type AdminOrderStatus,
} from "@/modules/admin/services/order-admin-service";

export const metadata: Metadata = {
  title: "Orders | Commerce-Core Admin",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

const placedFormatter = new Intl.DateTimeFormat(siteConfig.currency.locale, {
  dateStyle: "medium",
});

const STATUS_LABELS: Record<AdminOrderStatus, string> = {
  pending: "Pending",
  paid: "Paid",
  shipped: "Shipped",
  delivered: "Delivered",
  cancelled: "Cancelled",
};

const STATUS_STYLES: Record<AdminOrderStatus, string> = {
  pending: "bg-amber-100 text-amber-800",
  paid: "bg-emerald-100 text-emerald-800",
  shipped: "bg-sky-100 text-sky-800",
  delivered: "bg-green-100 text-green-800",
  cancelled: "bg-rose-100 text-rose-800",
};

type OrdersPageProps = {
  searchParams: Promise<{ status?: string | string[] }>;
};

function resolveStatusFilter(
  value: string | string[] | undefined,
): AdminOrderStatus | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  return isAdminOrderStatus(trimmed) ? trimmed : undefined;
}

/**
 * Admin order list (DEC-030, DEC-040).
 *
 * Guarded independently by `authorizeAdminPage` so no order query runs for an
 * unauthorized visitor. The status filter is a validated query parameter;
 * unknown values are ignored and render the unfiltered list.
 */
export default async function AdminOrdersPage({
  searchParams,
}: OrdersPageProps) {
  const auth = await authorizeAdminPage("/admin/orders");

  if (!auth.authorized) {
    return <AdminForbidden />;
  }

  const status = resolveStatusFilter((await searchParams).status);
  const orders = await listAdminOrders(undefined, status);

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-foreground">
          Orders
        </h1>
        <p className="text-sm text-muted-foreground">
          Purchases and payment attempts, newest first.
        </p>
      </header>

      <nav aria-label="Filter orders by status">
        <ul className="flex flex-wrap gap-2 text-sm">
          <li>
            <Link
              href="/admin/orders"
              aria-current={status === undefined ? "page" : undefined}
              className={`inline-flex items-center rounded-full px-3 py-1 font-medium ${
                status === undefined
                  ? "bg-primary text-primary-foreground"
                  : "border bg-card text-muted-foreground hover:text-foreground"
              }`}
            >
              All
            </Link>
          </li>
          {ORDER_STATUSES.map((value) => (
            <li key={value}>
              <Link
                href={`/admin/orders?status=${value}`}
                aria-current={status === value ? "page" : undefined}
                className={`inline-flex items-center rounded-full px-3 py-1 font-medium ${
                  status === value
                    ? "bg-primary text-primary-foreground"
                    : "border bg-card text-muted-foreground hover:text-foreground"
                }`}
              >
                {STATUS_LABELS[value]}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      {orders.length === 0 ? (
        <p className="rounded-lg border bg-card p-6 text-sm text-muted-foreground">
          {status ? "No orders match this filter." : "No orders yet."}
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
                <tr key={order.orderNumber} className="hover:bg-muted/30">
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
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  const known = isAdminOrderStatus(status);
  const styles = known
    ? STATUS_STYLES[status]
    : "bg-muted text-muted-foreground";

  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${styles}`}
    >
      {known ? STATUS_LABELS[status] : status}
    </span>
  );
}
