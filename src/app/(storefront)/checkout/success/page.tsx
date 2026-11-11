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
  title: "Order received",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

// Reads the session and database per visitor; never cache or share this output.
export const dynamic = "force-dynamic";

const ORDER_NUMBER_PATTERN = /^[0-9]{1,9}$/;
const ACCESS_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

type SuccessPageProps = {
  searchParams: Promise<SearchParams>;
};

function parseOrderNumber(value: string | string[] | undefined): number | null {
  if (typeof value !== "string" || !ORDER_NUMBER_PATTERN.test(value)) {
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
 * Checkout success page (DEC-030, DEC-034). The redirect is never treated as
 * payment proof: the order's own status drives the banner, and a still-pending
 * order is shown as "confirming", never as success.
 *
 * A guest reaches their order with `?order=<number>&token=<access token>`; a
 * signed-in owner needs no token. A malformed token is simply ignored. An
 * unknown order and an unauthorized viewer both 404, so the page never reveals
 * which. The order number, token, email, and address are never logged.
 *
 * DEC-054 adds a guest-only recovery panel: it says the link was emailed,
 * suggests bookmarking, points to the uniform lookup page, and offers account
 * creation with the same address. It never renders the access token.
 */
export default async function CheckoutSuccessPage({
  searchParams,
}: SuccessPageProps) {
  const params = await searchParams;
  const orderNumber = parseOrderNumber(params.order);
  if (orderNumber === null) {
    notFound();
  }

  const session = await getSession();
  const userId = session?.user.id ?? null;
  const accessToken = parseAccessToken(params.token);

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
      <OrderView order={order} heading="Order received" />

      {order.status === "pending" && <OrderStatusRefresher />}

      {userId === null && (
        <section
          aria-labelledby="guest-order-recovery-heading"
          className="space-y-3 rounded-lg border p-4 text-sm"
        >
          <h2
            id="guest-order-recovery-heading"
            className="text-base font-semibold"
          >
            Keep your order link
          </h2>
          <p>
            We sent the order link to the email address you used at checkout.
          </p>
          <p>Bookmark this page so you can come back to it.</p>
          <p>
            Need the link again?{" "}
            <Link
              href="/orders/lookup"
              className="underline hover:text-foreground"
            >
              Find your order
            </Link>
            .
          </p>
          <p>
            <Link
              href="/sign-up?callbackUrl=%2Forders"
              className="underline hover:text-foreground"
            >
              Create an account with this email
            </Link>
          </p>
        </section>
      )}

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
