import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { AdminForbidden } from "@/components/admin/admin-forbidden";
import { OrderStatusActions } from "@/components/admin/order-status-actions";
import { PageHeader } from "@/components/admin/page-header";
import {
  OrderStatusBadge,
  StatusBadge,
  type StatusTone,
} from "@/components/admin/status-badge";
import { authorizeAdminPage } from "@/lib/auth/server";
import { siteConfig } from "@/lib/config/site";
import { getCountryName } from "@/lib/countries";
import { db } from "@/lib/db/client";
import { formatPrice } from "@/lib/utils";
import {
  getAdminOrderDetail,
  type AdminOrderDetail,
} from "@/modules/admin/services/order-admin-service";

export const metadata: Metadata = {
  title: "Order | Commerce-Core Admin",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

const dateFormatter = new Intl.DateTimeFormat(siteConfig.currency.locale, {
  dateStyle: "medium",
  timeZone: siteConfig.timeZone,
});

const PAYMENT_STATUS_LABELS: Record<string, string> = {
  pending: "Pending",
  succeeded: "Succeeded",
  failed: "Failed",
  expired: "Expired",
};

const PAYMENT_STATUS_TONES: Record<string, StatusTone> = {
  succeeded: "success",
  pending: "warning",
  failed: "danger",
  expired: "neutral",
};

function parseOrderNumber(value: string): number | null {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function ShippingAddress({ order }: { order: AdminOrderDetail }) {
  return (
    <section
      aria-labelledby="shipping-heading"
      className="space-y-3 rounded-lg border bg-card p-4 shadow-sm"
    >
      <h2
        id="shipping-heading"
        className="text-lg font-semibold tracking-tight text-foreground"
      >
        Shipping Address
      </h2>
      <address className="text-sm not-italic leading-6 text-muted-foreground">
        <span className="font-medium text-foreground">
          {order.shipping.name}
        </span>
        <br />
        {order.shipping.line1}
        <br />
        {order.shipping.line2 && (
          <>
            {order.shipping.line2}
            <br />
          </>
        )}
        {order.shipping.city}
        {order.shipping.region ? `, ${order.shipping.region}` : ""}{" "}
        {order.shipping.postalCode}
        <br />
        {getCountryName(order.shipping.country)}
      </address>
    </section>
  );
}

function PaymentSummary({ order }: { order: AdminOrderDetail }) {
  return (
    <section
      aria-labelledby="payment-heading"
      className="space-y-3 rounded-lg border bg-card p-4 shadow-sm"
    >
      <h2
        id="payment-heading"
        className="text-lg font-semibold tracking-tight text-foreground"
      >
        Payment
      </h2>
      {order.payment === null ? (
        <p className="text-sm text-muted-foreground">No payment record.</p>
      ) : (
        <dl className="space-y-2 text-sm">
          <div className="flex justify-between gap-4">
            <dt className="text-muted-foreground">Status</dt>
            <dd>
              <StatusBadge
                tone={PAYMENT_STATUS_TONES[order.payment.status] ?? "neutral"}
              >
                {PAYMENT_STATUS_LABELS[order.payment.status] ??
                  order.payment.status}
              </StatusBadge>
            </dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-muted-foreground">Amount</dt>
            <dd className="font-medium tabular-nums text-foreground">
              {formatPrice(order.payment.amount)}
            </dd>
          </div>
        </dl>
      )}
    </section>
  );
}

function LineItems({ order }: { order: AdminOrderDetail }) {
  return (
    <section aria-labelledby="items-heading" className="space-y-3">
      <h2
        id="items-heading"
        className="text-lg font-semibold tracking-tight text-foreground"
      >
        Line Items
      </h2>
      <div className="hidden md:block overflow-x-auto rounded-lg border bg-card shadow-sm">
        <table className="w-full text-left text-sm">
          <thead className="border-b bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th scope="col" className="px-4 py-3 font-medium">
                Product
              </th>
              <th scope="col" className="px-4 py-3 font-medium">
                SKU
              </th>
              <th scope="col" className="px-4 py-3 font-medium">
                Options
              </th>
              <th scope="col" className="px-4 py-3 text-right font-medium">
                Unit Price
              </th>
              <th scope="col" className="px-4 py-3 text-right font-medium">
                Quantity
              </th>
              <th scope="col" className="px-4 py-3 text-right font-medium">
                Line Total
              </th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {order.items.map((item, index) => (
              <tr key={`${item.sku}-${index}`}>
                <td className="px-4 py-3 text-foreground">
                  {item.productName}
                </td>
                <td className="px-4 py-3 font-mono text-xs text-muted-foreground">
                  {item.sku}
                </td>
                <td className="px-4 py-3 text-muted-foreground">
                  {item.optionLabel ?? "—"}
                </td>
                <td className="px-4 py-3 text-right tabular-nums text-foreground">
                  {formatPrice(item.unitPrice)}
                </td>
                <td className="px-4 py-3 text-right tabular-nums text-foreground">
                  {item.quantity}
                </td>
                <td className="px-4 py-3 text-right tabular-nums text-foreground">
                  {formatPrice(item.lineTotal)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="md:hidden divide-y rounded-lg border bg-card shadow-sm">
        {order.items.map((item, index) => (
          <li key={`${item.sku}-${index}`} className="space-y-1 p-3">
            <p className="font-medium text-foreground">{item.productName}</p>
            <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
              {item.optionLabel && <span>{item.optionLabel}</span>}
              <span className="font-mono">{item.sku}</span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm text-muted-foreground tabular-nums">
                {item.quantity} × {formatPrice(item.unitPrice)}
              </p>
              <p className="font-medium tabular-nums text-foreground">
                {formatPrice(item.lineTotal)}
              </p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function OrderTotals({ order }: { order: AdminOrderDetail }) {
  return (
    <div className="ml-auto w-full max-w-sm rounded-lg border bg-card p-4 shadow-sm">
      <dl className="space-y-2 text-sm">
        <div className="flex justify-between gap-6">
          <dt className="text-muted-foreground">Subtotal</dt>
          <dd className="tabular-nums text-foreground">
            {formatPrice(order.subtotal)}
          </dd>
        </div>
        <div className="flex justify-between gap-6">
          <dt className="text-muted-foreground">Shipping</dt>
          <dd className="tabular-nums text-foreground">
            {formatPrice(order.shippingTotal)}
          </dd>
        </div>
        <div className="flex justify-between gap-6 border-t pt-2 text-base font-semibold">
          <dt className="text-foreground">Total</dt>
          <dd className="tabular-nums text-foreground">
            {formatPrice(order.total)}
          </dd>
        </div>
      </dl>
    </div>
  );
}

type AdminOrderDetailPageProps = {
  params: Promise<{ orderNumber: string }>;
};

/**
 * Admin order detail (DEC-030, DEC-040).
 *
 * Guarded independently by `authorizeAdminPage` so no order query runs for an
 * unauthorized visitor. Invalid or unknown order numbers both 404.
 */
export default async function AdminOrderDetailPage({
  params,
}: AdminOrderDetailPageProps) {
  const { orderNumber: rawOrderNumber } = await params;
  const auth = await authorizeAdminPage(`/admin/orders/${rawOrderNumber}`);

  if (!auth.authorized) {
    return <AdminForbidden />;
  }

  const orderNumber = parseOrderNumber(rawOrderNumber);
  if (orderNumber === null) {
    notFound();
  }

  const order = await getAdminOrderDetail(db, orderNumber);
  if (order === null) {
    notFound();
  }

  const placed = `Placed ${dateFormatter.format(order.createdAt)} by ${order.email}`;
  const description = order.paidAt ? (
    <>
      {placed}{" "}
      <span className="whitespace-nowrap">
        · Paid {dateFormatter.format(order.paidAt)}
      </span>
    </>
  ) : (
    placed
  );

  return (
    <div className="space-y-8">
      <PageHeader
        title={`ORD-${order.orderNumber}`}
        description={description}
        backHref="/admin/orders"
        backLabel="Back to orders"
        actions={<OrderStatusBadge status={order.status} />}
      />

      <OrderStatusActions
        orderNumber={order.orderNumber}
        status={order.status}
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <ShippingAddress order={order} />
        <PaymentSummary order={order} />
      </div>

      <LineItems order={order} />
      <OrderTotals order={order} />
    </div>
  );
}
