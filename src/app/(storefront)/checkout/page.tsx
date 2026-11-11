import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";

import { CheckoutForm } from "@/components/storefront/checkout-form";
import { getCurrentUser } from "@/lib/auth/server";
import { siteConfig } from "@/lib/config/site";
import { formatPrice } from "@/lib/utils";
import { resolveCartIdentityForPage } from "@/modules/cart/cart-page-session";
import * as cartService from "@/modules/cart/services/cart-service";

export const metadata: Metadata = {
  title: "Checkout",
  robots: { index: false, follow: false },
};

// Reads cookies and cart state per visitor; never cache or share this output.
export const dynamic = "force-dynamic";

/**
 * Checkout page (DEC-030/DEC-036): a Server Component reading the Cart service
 * directly — no HTTP round-trip and no public read API. Prices and totals come
 * from the live cart read; the client form never computes or sends money.
 *
 * The signed-in user's email is the only session data passed to the client,
 * and only as the prefilled form value. The `isGuest` boolean (DEC-054) tells
 * the form to show the guest-only email confirmation and sign-in note; it
 * carries no identity data. Email, address, and cart contents are never
 * logged.
 */
export default async function CheckoutPage() {
  const identity = await resolveCartIdentityForPage();
  const cart = await cartService.getCart(identity);

  if (cart.lines.length === 0) {
    redirect("/cart");
  }

  const shipping = siteConfig.shipping.flatRateMinorUnits;
  const total = cart.subtotal + shipping;
  const hasUnavailableLine = cart.lines.some((line) => !line.purchasable);

  const user = await getCurrentUser();

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-10 sm:px-6">
      <h1 className="text-3xl font-semibold tracking-tight">Checkout</h1>

      <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_24rem] lg:gap-12">
        {hasUnavailableLine ? (
          <div className="space-y-3">
            <p className="text-destructive">
              Some items in your cart are no longer available. Remove them to
              continue.
            </p>
            <Link href="/cart" className="underline hover:text-foreground">
              Back to cart
            </Link>
          </div>
        ) : (
          <CheckoutForm
            defaultEmail={user?.email ?? ""}
            isGuest={user === null}
          />
        )}

        <aside
          aria-labelledby="order-summary-heading"
          className="order-first h-fit space-y-4 self-start rounded-xl border bg-card p-5 lg:order-last lg:sticky lg:top-40"
        >
          <h2 id="order-summary-heading" className="text-lg font-semibold">
            Order summary
          </h2>

          <ul className="space-y-3">
            {cart.lines.map((line) => (
              <li key={line.variantId} className="flex items-center gap-3">
                {line.imageUrl ? (
                  <Image
                    src={line.imageUrl}
                    alt={line.imageAlt ?? ""}
                    width={56}
                    height={56}
                    className="h-14 w-14 shrink-0 rounded-md bg-muted object-contain"
                  />
                ) : (
                  <div
                    aria-hidden="true"
                    className="h-14 w-14 shrink-0 rounded-md bg-muted"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{line.productName}</p>
                  {line.optionLabel !== null && (
                    <p className="text-sm text-muted-foreground">
                      {line.optionLabel}
                    </p>
                  )}
                  <p className="text-sm text-muted-foreground">
                    Qty {line.quantity}
                  </p>
                </div>
                <p className="shrink-0 text-right font-medium">
                  {formatPrice(line.lineTotal)}
                </p>
              </li>
            ))}
          </ul>

          <dl className="space-y-2 border-t pt-3 text-sm">
            <div className="flex justify-between gap-4">
              <dt>Subtotal</dt>
              <dd>{formatPrice(cart.subtotal)}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt>Shipping</dt>
              <dd>{formatPrice(shipping)}</dd>
            </div>
            <div className="flex justify-between gap-4 border-t pt-2 text-base font-semibold">
              <dt>Total</dt>
              <dd>{formatPrice(total)}</dd>
            </div>
          </dl>

          <p className="text-sm text-muted-foreground">
            The final amount is confirmed at payment.
          </p>
        </aside>
      </div>
    </div>
  );
}
