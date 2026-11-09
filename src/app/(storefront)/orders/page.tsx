import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { getSession } from "@/lib/auth/server";
import { siteConfig } from "@/lib/config/site";
import { db } from "@/lib/db/client";
import { formatPrice } from "@/lib/utils";
import {
  claimGuestOrdersByEmail,
  listOrdersForUser,
  type OrderSummary,
} from "@/modules/orders/services/order-service";

export const metadata: Metadata = {
  title: "Your orders",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

// Reads the session and database per visitor; never cache or share this output.
export const dynamic = "force-dynamic";

const ORDER_HISTORY_LIMIT = 50;

const placedFormatter = new Intl.DateTimeFormat(siteConfig.currency.locale, {
  dateStyle: "medium",
});

const STATUS_LABELS: Record<OrderSummary["status"], string> = {
  pending: "Pending",
  paid: "Paid",
  cancelled: "Cancelled",
  shipped: "Shipped",
  delivered: "Delivered",
};

// The sign-in page validates this with `safeRedirectTarget` (src/lib/utils.ts),
// the same callbackUrl convention the proxy uses when it redirects /admin.
const SIGN_IN_HREF = `/sign-in?${new URLSearchParams({
  callbackUrl: "/orders",
}).toString()}`;

/**
 * Customer order history (DEC-030, DEC-034). Only the signed-in owner's
 * purchases are listed; every row links by order number, which the owner may
 * open without a guest access token. The user id, order ids, tokens, email,
 * and addresses are never rendered or logged.
 */
export default async function OrdersPage() {
  const session = await getSession();
  if (!session) {
    redirect(SIGN_IN_HREF);
  }

  // DEC-052: only a verified user-row email may claim matching guest orders.
  // The flag comes exclusively from `session.user.emailVerified`; provider,
  // configuration, or anything else is never used as a substitute.
  if (session.user.emailVerified === true) {
    await claimGuestOrdersByEmail(db, {
      userId: session.user.id,
      email: session.user.email,
    });
  }

  // History is only orders whose user_id is the signed-in user.
  const orders = await listOrdersForUser(
    db,
    session.user.id,
    ORDER_HISTORY_LIMIT,
  );

  return (
    <div className="mx-auto w-full max-w-3xl space-y-8 px-4 py-10 sm:px-6">
      <h1 className="text-3xl font-semibold tracking-tight">Your orders</h1>

      {orders.length === 0 ? (
        <div className="space-y-3">
          <p className="text-muted-foreground">You have no orders yet.</p>
          <Link href="/products" className="underline hover:text-foreground">
            Continue shopping
          </Link>
        </div>
      ) : (
        <ul className="divide-y border-y">
          {orders.map((order) => (
            <li key={order.orderNumber}>
              <Link
                href={`/orders/${order.orderNumber}`}
                className="flex items-start justify-between gap-4 py-4 hover:bg-muted/50"
              >
                <div className="space-y-1">
                  <p className="font-medium">ORD-{order.orderNumber}</p>
                  <p className="text-sm text-muted-foreground">
                    Placed {placedFormatter.format(order.createdAt)}
                  </p>
                </div>
                <div className="space-y-1 text-right text-sm">
                  <p className="font-medium">{STATUS_LABELS[order.status]}</p>
                  <p className="text-muted-foreground">
                    {order.itemCount}{" "}
                    {order.itemCount === 1 ? "item" : "items"}
                  </p>
                  <p className="font-medium">{formatPrice(order.total)}</p>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {orders.length === ORDER_HISTORY_LIMIT && (
        <p className="text-sm text-muted-foreground">
          Showing your {ORDER_HISTORY_LIMIT} most recent orders.
        </p>
      )}
    </div>
  );
}
