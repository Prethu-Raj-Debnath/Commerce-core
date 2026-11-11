import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import type { SearchParams } from "@/components/storefront/pagination";
import { OrderStatusRefresher } from "@/components/storefront/order-status-refresher";
import { OrderView } from "@/components/storefront/order-view";
import { buttonVariants } from "@/components/ui/button";
import { getSession } from "@/lib/auth/server";
import { db } from "@/lib/db/client";
import { getOrderForViewer } from "@/modules/orders/services/order-service";

export const metadata: Metadata = {
  title: "Order",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

// Reads the session and database per visitor; never cache or share this output.
export const dynamic = "force-dynamic";

const ORDER_NUMBER_PATTERN = /^[0-9]{1,9}$/;
const ACCESS_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

type OrderPageProps = {
  params: Promise<{ orderNumber: string }>;
  searchParams: Promise<SearchParams>;
};

function parseOrderNumber(value: string): number | null {
  if (!ORDER_NUMBER_PATTERN.test(value)) {
    return null;
  }
  const parsed = Number(value);
  return parsed > 0 ? parsed : null;
}

function parseAccessToken(value: string | string[] | undefined): string | null {
  return typeof value === "string" && ACCESS_TOKEN_PATTERN.test(value)
    ? value
    : null;
}

/**
 * Order viewing page (DEC-030, DEC-034). The path carries the human-readable
 * order number; a guest supplies `?token=<access token>`, while a signed-in
 * owner needs none. An invalid path parameter always 404s; an unknown order and
 * an unauthorized viewer both 404 so the page never reveals which. The order
 * number, token, email, and address are never logged.
 */
export default async function OrderPage({
  params,
  searchParams,
}: OrderPageProps) {
  const orderNumber = parseOrderNumber((await params).orderNumber);
  if (orderNumber === null) {
    notFound();
  }

  const session = await getSession();
  const userId = session?.user.id ?? null;
  const accessToken = parseAccessToken((await searchParams).token);

  const order = await getOrderForViewer(db, {
    orderNumber,
    userId,
    accessToken,
  });
  if (order === null) {
    notFound();
  }

  return (
    <div className="mx-auto w-full max-w-4xl space-y-8 px-4 py-10 sm:px-6">
      <OrderView order={order} heading={`Order ORD-${order.orderNumber}`} />

      {order.status === "pending" && <OrderStatusRefresher />}

      <nav className="flex flex-wrap gap-3">
        <Link href="/products" className={buttonVariants()}>
          Continue shopping
        </Link>
        {userId !== null && (
          <Link href="/orders" className={buttonVariants({ variant: "outline" })}>
            View all orders
          </Link>
        )}
      </nav>
    </div>
  );
}
