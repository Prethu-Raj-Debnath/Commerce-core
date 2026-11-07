import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { AdminForbidden } from "@/components/admin/admin-forbidden";
import { authorizeAdminPage } from "@/lib/auth/server";
import { siteConfig } from "@/lib/config/site";
import { formatPrice } from "@/lib/utils";
import {
  getAdminCustomerDetail,
  type AdminCustomerDetail,
} from "@/modules/customers/services/customer-service";

export const metadata: Metadata = {
  title: "Customer | Commerce-Core Admin",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

const dateFormatter = new Intl.DateTimeFormat(siteConfig.currency.locale, {
  dateStyle: "medium",
});

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ROLE_LABELS: Record<string, string> = {
  customer: "Customer",
  admin: "Administrator",
};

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

function SummaryCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border bg-card p-4 shadow-sm">
      <p className="text-sm font-medium text-muted-foreground">{label}</p>
      <p className="mt-2 text-2xl font-semibold tabular-nums tracking-tight text-foreground">
        {value}
      </p>
    </div>
  );
}

function OrderHistory({
  orders,
}: {
  orders: AdminCustomerDetail["orders"];
}) {
  if (orders.length === 0) {
    return (
      <p className="rounded-lg border bg-card p-6 text-sm text-muted-foreground">
        This customer has no orders yet.
      </p>
    );
  }

  return (
    <div className="overflow-x-auto rounded-lg border bg-card shadow-sm">
      <table className="w-full text-left text-sm">
        <thead className="border-b bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
          <tr>
            <th scope="col" className="px-4 py-3 font-medium">
              Order
            </th>
            <th scope="col" className="px-4 py-3 font-medium">
              Status
            </th>
            <th scope="col" className="px-4 py-3 text-right font-medium">
              Items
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
              <td className="px-4 py-3">
                <StatusBadge status={order.status} />
              </td>
              <td className="px-4 py-3 text-right tabular-nums text-muted-foreground">
                {order.itemCount}{" "}
                {order.itemCount === 1 ? "item" : "items"}
              </td>
              <td className="px-4 py-3 text-right tabular-nums text-foreground">
                {formatPrice(order.total)}
              </td>
              <td className="px-4 py-3 text-right text-muted-foreground">
                {dateFormatter.format(order.createdAt)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

type CustomerDetailPageProps = {
  params: Promise<{ id: string }>;
};

/**
 * Admin customer detail (DEC-030, DEC-040).
 *
 * Guarded independently by `authorizeAdminPage` so no customer query runs for
 * an unauthorized visitor. Invalid ids and unknown customers both 404.
 */
export default async function CustomerDetailPage({
  params,
}: CustomerDetailPageProps) {
  const { id } = await params;
  const auth = await authorizeAdminPage(`/admin/customers/${id}`);

  if (!auth.authorized) {
    return <AdminForbidden />;
  }

  if (!UUID_PATTERN.test(id)) {
    notFound();
  }

  const customer = await getAdminCustomerDetail(undefined, id);
  if (customer === null) {
    notFound();
  }

  return (
    <div className="space-y-8">
      <div>
        <Link
          href="/admin/customers"
          className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          ← Back to customers
        </Link>
      </div>

      <header className="space-y-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            {customer.name}
          </h1>
          <p className="text-sm text-muted-foreground">{customer.email}</p>
        </div>

        <dl className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
          <div className="flex items-center gap-2">
            <dt className="text-muted-foreground">Email status</dt>
            <dd>
              <span
                className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${
                  customer.emailVerified
                    ? "bg-emerald-100 text-emerald-800"
                    : "bg-amber-100 text-amber-800"
                }`}
              >
                {customer.emailVerified ? "Verified" : "Unverified"}
              </span>
            </dd>
          </div>
          <div className="flex items-center gap-2">
            <dt className="text-muted-foreground">Role</dt>
            <dd className="font-medium text-foreground">
              {ROLE_LABELS[customer.role] ?? customer.role}
            </dd>
          </div>
          <div className="flex items-center gap-2">
            <dt className="text-muted-foreground">Member since</dt>
            <dd className="font-medium text-foreground">
              {dateFormatter.format(customer.createdAt)}
            </dd>
          </div>
        </dl>
      </header>

      <section aria-labelledby="customer-stats-heading" className="space-y-3">
        <h2
          id="customer-stats-heading"
          className="text-lg font-semibold tracking-tight text-foreground"
        >
          Summary
        </h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <SummaryCard
            label="Total Spent"
            value={formatPrice(customer.totalSpent)}
          />
          <SummaryCard
            label="Completed Orders"
            value={String(customer.orderCount)}
          />
        </div>
      </section>

      <section aria-labelledby="customer-orders-heading" className="space-y-3">
        <h2
          id="customer-orders-heading"
          className="text-lg font-semibold tracking-tight text-foreground"
        >
          Order History
        </h2>
        <OrderHistory orders={customer.orders} />
      </section>
    </div>
  );
}
