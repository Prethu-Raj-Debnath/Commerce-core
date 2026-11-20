import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { AdminForbidden } from "@/components/admin/admin-forbidden";
import { PageHeader } from "@/components/admin/page-header";
import { OrderStatusBadge, StatusBadge } from "@/components/admin/status-badge";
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
  timeZone: siteConfig.timeZone,
});

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ROLE_LABELS: Record<string, string> = {
  customer: "Customer",
  admin: "Administrator",
};

function SummaryCard({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint: string;
}) {
  return (
    <div className="rounded-lg border bg-card p-4 shadow-sm">
      <p className="text-sm font-medium text-muted-foreground">{label}</p>
      <p className="mt-2 text-2xl font-semibold tabular-nums tracking-tight text-foreground">
        {value}
      </p>
      <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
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
    <>
      <div className="hidden md:block overflow-x-auto rounded-lg border bg-card shadow-sm">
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
                    ORD-{order.orderNumber}
                  </Link>
                </td>
                <td className="px-4 py-3">
                  <OrderStatusBadge status={order.status} />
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

      <ul className="md:hidden divide-y rounded-lg border bg-card shadow-sm">
        {orders.map((order) => (
          <li key={order.orderNumber} className="space-y-1 p-3">
            <div className="flex items-center justify-between gap-3">
              <Link
                href={`/admin/orders/${order.orderNumber}`}
                className="font-medium tabular-nums text-foreground underline-offset-4 hover:underline"
              >
                ORD-{order.orderNumber}
              </Link>
              <OrderStatusBadge status={order.status} />
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm text-muted-foreground">
                {dateFormatter.format(order.createdAt)}
              </span>
              <span className="text-sm tabular-nums text-foreground">
                {order.itemCount}{" "}
                {order.itemCount === 1 ? "item" : "items"} ·{" "}
                {formatPrice(order.total)}
              </span>
            </div>
          </li>
        ))}
      </ul>
    </>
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
      <PageHeader
        title={customer.name}
        description={customer.email}
        backHref="/admin/customers"
        backLabel="Back to customers"
      />

      <dl className="grid gap-4 rounded-lg border bg-card p-4 shadow-sm sm:grid-cols-3">
        <div className="space-y-1">
          <dt className="text-xs uppercase tracking-wide text-muted-foreground">
            Email status
          </dt>
          <dd className="text-sm font-medium">
            <StatusBadge tone={customer.emailVerified ? "success" : "warning"}>
              {customer.emailVerified ? "Verified" : "Unverified"}
            </StatusBadge>
          </dd>
        </div>
        <div className="space-y-1">
          <dt className="text-xs uppercase tracking-wide text-muted-foreground">
            Role
          </dt>
          <dd className="text-sm font-medium">
            {ROLE_LABELS[customer.role] ?? customer.role}
          </dd>
        </div>
        <div className="space-y-1">
          <dt className="text-xs uppercase tracking-wide text-muted-foreground">
            Member since
          </dt>
          <dd className="text-sm font-medium">
            {dateFormatter.format(customer.createdAt)}
          </dd>
        </div>
      </dl>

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
            hint="Paid, shipped and delivered orders only"
          />
          <SummaryCard
            label="Completed Orders"
            value={String(customer.orderCount)}
            hint="Paid, shipped and delivered"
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
        <p className="text-sm text-muted-foreground">
          Orders placed as a guest are added here after the customer signs in
          with a verified email and opens their Orders page.
        </p>
        <OrderHistory orders={customer.orders} />
      </section>
    </div>
  );
}
