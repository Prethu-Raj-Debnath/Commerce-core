import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronRight, ShoppingBag } from "lucide-react";

import { buttonVariants } from "@/components/ui/button";
import { OrderStatusBadge } from "@/components/ui/status-badge";
import { getSession } from "@/lib/auth/server";
import { siteConfig } from "@/lib/config/site";
import { db } from "@/lib/db/client";
import { formatPrice } from "@/lib/utils";
import {
  claimGuestOrdersByEmail,
  listOrdersForUser,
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
  timeZone: siteConfig.timeZone,
});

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
      <div className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight">Your orders</h1>
        <p className="text-sm text-muted-foreground">
          Orders appear here once payment is confirmed.
        </p>
      </div>

      {orders.length === 0 ? (
        <div className="space-y-3 rounded-xl border bg-card p-8 text-center">
          <ShoppingBag
            aria-hidden="true"
            className="mx-auto size-8 text-muted-foreground"
          />
          <p className="font-medium">You have no orders yet.</p>
          <p className="text-sm text-muted-foreground">
            When you place an order it will appear here.
          </p>
          <Link href="/products" className={buttonVariants()}>
            Start shopping
          </Link>
        </div>
      ) : (
        <ul className="space-y-3">
          {orders.map((order) => (
            <li key={order.orderNumber}>
              <Link
                href={`/orders/${order.orderNumber}`}
                className="group block rounded-xl border bg-card p-4 transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <div className="flex items-center justify-between gap-3">
                  <span className="font-semibold">ORD-{order.orderNumber}</span>
                  <OrderStatusBadge status={order.status} />
                </div>
                <div className="mt-2 flex items-baseline justify-between gap-3">
                  <p className="text-sm text-muted-foreground">
                    Placed {placedFormatter.format(order.createdAt)}
                  </p>
                  <div className="flex items-center gap-3">
                    <span className="text-sm text-muted-foreground">
                      {order.itemCount}{" "}
                      {order.itemCount === 1 ? "item" : "items"}
                    </span>
                    <span className="font-semibold tabular-nums">
                      {formatPrice(order.total)}
                    </span>
                    <ChevronRight
                      aria-hidden="true"
                      className="size-4 text-muted-foreground"
                    />
                  </div>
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
