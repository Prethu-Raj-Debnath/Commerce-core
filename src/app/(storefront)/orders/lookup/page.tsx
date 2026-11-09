import type { Metadata } from "next";

import { OrderLookupForm } from "@/components/storefront/order-lookup-form";

export const metadata: Metadata = {
  title: "Find your order",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

/**
 * Guest order-link lookup page (DEC-054). The form posts to a thin API route;
 * this page itself reads no session or order data, so it cannot reveal whether
 * an order exists. The `/orders/:path*` response headers from DEC-053 also
 * apply here (no-referrer, no-store, noindex).
 */
export default function OrderLookupPage() {
  return (
    <div className="mx-auto w-full max-w-xl space-y-8 px-4 py-10 sm:px-6">
      <div className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight">
          Find your order
        </h1>
        <p className="text-muted-foreground">
          Enter your order number and the email address you used at checkout.
        </p>
      </div>

      <OrderLookupForm />
    </div>
  );
}
