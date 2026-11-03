import type { Metadata } from "next";
import Link from "next/link";

import { CartItemControls } from "@/components/storefront/cart-item-controls";
import { formatPrice } from "@/lib/utils";
import { resolveCartIdentityForPage } from "@/modules/cart/cart-page-session";
import * as cartService from "@/modules/cart/services/cart-service";

export const metadata: Metadata = {
  title: "Cart",
  robots: { index: false, follow: false },
};

// Reads cookies and cart state per visitor; never cache or share this output.
export const dynamic = "force-dynamic";

/**
 * Cart page (DEC-030/DEC-036): a Server Component reading the Cart service
 * directly — no HTTP round-trip. Prices and the subtotal come from the service
 * (live variant prices, unavailable lines excluded from the subtotal).
 */
export default async function CartPage() {
  const identity = await resolveCartIdentityForPage();
  const cart = await cartService.getCart(identity);

  return (
    <div className="mx-auto w-full max-w-4xl space-y-8 px-4 py-10 sm:px-6">
      <h1 className="text-3xl font-semibold tracking-tight">Cart</h1>

      {cart.lines.length === 0 ? (
        <div className="space-y-3">
          <p className="text-muted-foreground">Your cart is empty.</p>
          <Link
            href="/products"
            className="underline hover:text-foreground"
          >
            Continue shopping
          </Link>
        </div>
      ) : (
        <>
          <ul className="divide-y border-y">
            {cart.lines.map((line) => (
              <li
                key={line.variantId}
                className="grid gap-4 py-4 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-start"
              >
                <div className="space-y-1">
                  <Link
                    href={`/products/${line.productSlug}`}
                    className="font-medium hover:underline"
                  >
                    {line.productName}
                  </Link>
                  {line.optionLabel !== null && (
                    <p className="text-sm text-muted-foreground">
                      {line.optionLabel}
                    </p>
                  )}
                  {!line.purchasable && (
                    <p className="text-sm text-destructive">
                      No longer available
                    </p>
                  )}
                  {line.purchasable &&
                    line.quantity > line.availableQuantity && (
                      <p className="text-sm text-muted-foreground">
                        Only {line.availableQuantity} in stock
                      </p>
                    )}
                </div>

                <div className="space-y-1 text-sm">
                  <p className="text-muted-foreground">
                    {formatPrice(line.unitPrice)} each
                  </p>
                  <p className="font-medium">
                    {formatPrice(line.lineTotal)}
                  </p>
                </div>

                <CartItemControls
                  variantId={line.variantId}
                  quantity={line.quantity}
                  purchasable={line.purchasable}
                />
              </li>
            ))}
          </ul>

          <div className="space-y-1">
            <p className="text-lg">
              Subtotal:{" "}
              <span className="font-semibold">
                {formatPrice(cart.subtotal)}
              </span>
            </p>
            <p className="text-sm text-muted-foreground">
              Shipping calculated at checkout.
            </p>
            {cart.lines.every((line) => line.purchasable) ? (
              <Link href="/checkout" className="underline hover:text-foreground">
                Proceed to checkout
              </Link>
            ) : (
              <p className="text-sm text-destructive">
                Remove unavailable items to continue.
              </p>
            )}
          </div>
        </>
      )}
    </div>
  );
}
