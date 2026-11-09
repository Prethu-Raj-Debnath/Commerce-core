import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Payment cancelled",
  robots: { index: false, follow: false },
};

/**
 * Checkout cancel page (DEC-036). Informational only: it must not mutate
 * state. The held reservation is released by the Stripe session-expiry
 * webhook or by a later checkout's supersede, never by this page. No session
 * or database reads happen here, but the page is rendered inside the
 * storefront layout whose header reads the session on every request
 * (components/storefront/account-nav.tsx), so it is request-dynamic in
 * practice, not static.
 */
export default function CheckoutCancelPage() {
  return (
    <div className="mx-auto w-full max-w-2xl space-y-6 px-4 py-10 sm:px-6">
      <h1 className="text-3xl font-semibold tracking-tight">
        Payment cancelled
      </h1>

      <div className="space-y-2">
        <p className="text-muted-foreground">
          Your payment was cancelled. Your cart is still saved, and your order
          was not charged.
        </p>
      </div>

      <div className="flex flex-wrap gap-4 text-sm">
        <Link href="/cart" className="underline hover:text-foreground">
          Return to cart
        </Link>
        <Link href="/products" className="underline hover:text-foreground">
          Continue shopping
        </Link>
      </div>
    </div>
  );
}
