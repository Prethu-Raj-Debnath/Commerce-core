import { Check, CheckCircle2, Clock, type LucideIcon, XCircle } from "lucide-react";

import { siteConfig } from "@/lib/config/site";
import { countries } from "@/lib/countries";
import { cn, formatPrice } from "@/lib/utils";
import type { OrderView } from "@/modules/orders/services/order-service";

const placedFormatter = new Intl.DateTimeFormat(siteConfig.currency.locale, {
  dateStyle: "medium",
});

type StatusPresentation = {
  title: string;
  detail?: string;
  icon: LucideIcon;
  iconClassName: string;
  containerClassName: string;
};

const STATUS_PRESENTATION: Record<OrderView["status"], StatusPresentation> = {
  pending: {
    title: "We're confirming your payment.",
    detail: "This can take a few seconds.",
    icon: Clock,
    iconClassName: "text-muted-foreground",
    containerClassName: "bg-muted",
  },
  paid: {
    title: "Thank you! Your order is confirmed.",
    icon: CheckCircle2,
    iconClassName: "text-success",
    containerClassName: "border-success/30 bg-success/10",
  },
  cancelled: {
    title: "This payment wasn't completed and the order was cancelled.",
    icon: XCircle,
    iconClassName: "text-destructive",
    containerClassName: "border-destructive/30 bg-destructive/10",
  },
  shipped: {
    title: "Your order has shipped.",
    icon: CheckCircle2,
    iconClassName: "text-success",
    containerClassName: "border-success/30 bg-success/10",
  },
  delivered: {
    title: "Your order was delivered.",
    icon: CheckCircle2,
    iconClassName: "text-success",
    containerClassName: "border-success/30 bg-success/10",
  },
};

const PROGRESS_STEPS = ["Paid", "Shipped", "Delivered"] as const;

/**
 * The index of the current step. `pending` is still awaiting payment, so Paid
 * is current; `delivered` completes every step and has no current one.
 */
function progressIndex(status: OrderView["status"]): number {
  switch (status) {
    case "pending":
      return 0;
    case "paid":
      return 1;
    case "shipped":
      return 2;
    case "delivered":
      return 3;
    case "cancelled":
      return -1;
  }
}

/**
 * Read-only order snapshot view (DEC-034). Every value comes from the order
 * service's immutable snapshot, and every customer-supplied string is rendered
 * as plain React children — never as raw HTML.
 */
export function OrderView({
  order,
  heading,
}: {
  order: OrderView;
  heading: string;
}) {
  const presentation = STATUS_PRESENTATION[order.status];
  const StatusIcon = presentation.icon;
  const currentStep = progressIndex(order.status);
  const line2 = order.shipping.line2?.trim() ? order.shipping.line2 : null;
  const region = order.shipping.region?.trim() ? order.shipping.region : null;
  const countryName =
    countries.find(
      (country) => country.code === order.shipping.country.toUpperCase(),
    )?.name ?? order.shipping.country;
  const cityLine =
    region === null
      ? `${order.shipping.city} ${order.shipping.postalCode}`
      : `${order.shipping.city}, ${region} ${order.shipping.postalCode}`;

  return (
    <div className="space-y-8">
      <h1 className="text-3xl font-semibold tracking-tight">{heading}</h1>

      <div
        className={cn(
          "flex gap-3 rounded-xl border p-5",
          presentation.containerClassName,
        )}
      >
        <StatusIcon
          aria-hidden="true"
          className={cn("size-6 shrink-0", presentation.iconClassName)}
        />
        <div className="space-y-1">
          <p className="text-lg font-semibold">{presentation.title}</p>
          {presentation.detail !== undefined && (
            <p className="text-base text-muted-foreground">
              {presentation.detail}
            </p>
          )}
        </div>
      </div>

      <section className="rounded-xl border p-5">
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
          <div>
            <dt className="text-sm text-muted-foreground">Order number</dt>
            <dd className="text-base font-semibold">
              ORD-{order.orderNumber}
            </dd>
          </div>
          <div>
            <dt className="text-sm text-muted-foreground">Placed</dt>
            <dd className="text-base">
              {placedFormatter.format(order.createdAt)}
            </dd>
          </div>
          <div className="col-span-2 min-w-0 sm:col-span-1">
            <dt className="text-sm text-muted-foreground">Email</dt>
            <dd className="text-base break-words">{order.email}</dd>
          </div>
        </dl>
      </section>

      {order.status !== "cancelled" && (
        <section aria-label="Order progress">
          <ol className="relative grid grid-cols-3">
            <span
              aria-hidden="true"
              className="absolute top-4 left-[16.667%] right-[16.667%] h-px bg-border"
            />
            {PROGRESS_STEPS.map((label, index) => {
              const completed = index < currentStep;
              const current = index === currentStep;

              return (
                <li
                  key={label}
                  aria-current={current ? "step" : undefined}
                  className="flex flex-col items-center gap-2"
                >
                  <span
                    className={cn(
                      "relative z-10 flex size-8 items-center justify-center rounded-full",
                      completed
                        ? "bg-primary text-primary-foreground"
                        : current
                          ? "bg-background ring-2 ring-primary"
                          : "bg-muted",
                    )}
                  >
                    {completed && (
                      <Check aria-hidden="true" className="size-4" />
                    )}
                  </span>
                  <span className="text-sm font-medium">{label}</span>
                </li>
              );
            })}
          </ol>
        </section>
      )}

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-10">
        <section className="space-y-4" aria-labelledby="order-items-heading">
          <h2 id="order-items-heading" className="text-xl font-semibold">
            Items
          </h2>
          <ul className="divide-y border-y">
            {order.items.map((item, index) => (
              <li
                key={`${item.sku}-${index}`}
                className="flex items-start justify-between gap-4 py-3"
              >
                <div className="space-y-1">
                  <p className="text-base font-medium">{item.productName}</p>
                  {item.optionLabel !== null && (
                    <p className="text-sm text-muted-foreground">
                      {item.optionLabel}
                    </p>
                  )}
                  <p className="text-sm text-muted-foreground">
                    Qty {item.quantity}
                  </p>
                </div>
                <div className="shrink-0 space-y-1 text-right">
                  <p className="font-semibold">
                    {formatPrice(item.lineTotal)}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {formatPrice(item.unitPrice)} each
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <div className="space-y-4">
          <section className="rounded-xl border p-5">
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between gap-4">
                <dt>Subtotal</dt>
                <dd>{formatPrice(order.subtotal)}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt>Shipping</dt>
                <dd>{formatPrice(order.shippingTotal)}</dd>
              </div>
              <div className="flex justify-between gap-4 border-t pt-2 text-base font-semibold">
                <dt>Total</dt>
                <dd>{formatPrice(order.total)}</dd>
              </div>
            </dl>
          </section>

          <section
            className="space-y-2 rounded-xl border p-5"
            aria-labelledby="shipping-address-heading"
          >
            <h2
              id="shipping-address-heading"
              className="text-lg font-semibold"
            >
              Shipping address
            </h2>
            <address className="space-y-0.5 text-base not-italic">
              <p>{order.shipping.name}</p>
              <p>{order.shipping.line1}</p>
              {line2 !== null && <p>{line2}</p>}
              <p>{cityLine}</p>
              <p>{countryName}</p>
            </address>
          </section>
        </div>
      </div>
    </div>
  );
}
