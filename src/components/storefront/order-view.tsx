import { siteConfig } from "@/lib/config/site";
import { formatPrice } from "@/lib/utils";
import type { OrderView } from "@/modules/orders/services/order-service";

const placedFormatter = new Intl.DateTimeFormat(siteConfig.currency.locale, {
  dateStyle: "medium",
});

type StatusMessage = {
  title: string;
  detail?: string;
};

const STATUS_MESSAGES: Record<OrderView["status"], StatusMessage> = {
  pending: {
    title: "We're confirming your payment.",
    detail: "This can take a few seconds.",
  },
  paid: { title: "Thank you! Your order is confirmed." },
  cancelled: {
    title: "This payment wasn't completed and the order was cancelled.",
  },
  shipped: { title: "Your order has shipped." },
  delivered: { title: "Your order was delivered." },
};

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
  const message = STATUS_MESSAGES[order.status];
  const line2 = order.shipping.line2?.trim() ? order.shipping.line2 : null;
  const region = order.shipping.region?.trim() ? order.shipping.region : null;

  return (
    <div className="space-y-8">
      <h1 className="text-3xl font-semibold tracking-tight">{heading}</h1>

      <div className="rounded-lg border p-4">
        <p className="font-medium">{message.title}</p>
        {message.detail !== undefined && (
          <p className="text-sm text-muted-foreground">{message.detail}</p>
        )}
      </div>

      <section className="space-y-1 text-sm">
        <p className="font-medium">ORD-{order.orderNumber}</p>
        <p className="text-muted-foreground">
          Placed {placedFormatter.format(order.createdAt)}
        </p>
        <p className="text-muted-foreground">{order.email}</p>
      </section>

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
                <p className="font-medium">{item.productName}</p>
                {item.optionLabel !== null && (
                  <p className="text-sm text-muted-foreground">
                    {item.optionLabel}
                  </p>
                )}
                <p className="text-sm text-muted-foreground">
                  Quantity: {item.quantity}
                </p>
              </div>
              <div className="space-y-1 text-right text-sm">
                <p className="text-muted-foreground">
                  {formatPrice(item.unitPrice)} each
                </p>
                <p className="font-medium">{formatPrice(item.lineTotal)}</p>
              </div>
            </li>
          ))}
        </ul>

        <dl className="space-y-1 text-sm">
          <div className="flex justify-between">
            <dt>Subtotal</dt>
            <dd>{formatPrice(order.subtotal)}</dd>
          </div>
          <div className="flex justify-between">
            <dt>Shipping</dt>
            <dd>{formatPrice(order.shippingTotal)}</dd>
          </div>
          <div className="flex justify-between border-t pt-2 text-base font-semibold">
            <dt>Total</dt>
            <dd>{formatPrice(order.total)}</dd>
          </div>
        </dl>
      </section>

      <section className="space-y-2" aria-labelledby="shipping-address-heading">
        <h2 id="shipping-address-heading" className="text-xl font-semibold">
          Shipping address
        </h2>
        <address className="space-y-0.5 text-sm not-italic text-muted-foreground">
          <p>{order.shipping.name}</p>
          <p>{order.shipping.line1}</p>
          {line2 !== null && <p>{line2}</p>}
          <p>{order.shipping.city}</p>
          {region !== null && <p>{region}</p>}
          <p>{order.shipping.postalCode}</p>
          <p>{order.shipping.country}</p>
        </address>
      </section>
    </div>
  );
}
