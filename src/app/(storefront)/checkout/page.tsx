import type { Metadata } from "next";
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
    <div className="mx-auto w-full max-w-4xl space-y-8 px-4 py-10 sm:px-6">
      <h1 className="text-3xl font-semibold tracking-tight">Checkout</h1>

      <section className="space-y-4" aria-labelledby="order-summary-heading">
        <h2 id="order-summary-heading" className="text-xl font-semibold">
          Order summary
        </h2>

        <ul className="divide-y border-y">
          {cart.lines.map((line) => (
            <li
              key={line.variantId}
              className="flex items-start justify-between gap-4 py-3"
            >
              <div className="space-y-1">
                <p className="font-medium">{line.productName}</p>
                {line.optionLabel !== null && (
                  <p className="text-sm text-muted-foreground">
                    {line.optionLabel}
                  </p>
                )}
                <p className="text-sm text-muted-foreground">
                  Quantity: {line.quantity}
                </p>
              </div>
              <p className="font-medium">{formatPrice(line.lineTotal)}</p>
            </li>
          ))}
        </ul>

        <dl className="space-y-1 text-sm">
          <div className="flex justify-between">
            <dt>Subtotal</dt>
            <dd>{formatPrice(cart.subtotal)}</dd>
          </div>
          <div className="flex justify-between">
            <dt>Shipping</dt>
            <dd>{formatPrice(shipping)}</dd>
          </div>
          <div className="flex justify-between border-t pt-2 text-base font-semibold">
            <dt>Total</dt>
            <dd>{formatPrice(total)}</dd>
          </div>
        </dl>

        <p className="text-sm text-muted-foreground">
          The final amount is confirmed at payment.
        </p>
      </section>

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
    </div>
  );
}
