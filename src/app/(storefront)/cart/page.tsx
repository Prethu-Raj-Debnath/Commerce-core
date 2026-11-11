import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ShoppingBag } from "lucide-react";

import { Button, buttonVariants } from "@/components/ui/button";
import { CartItemControls } from "@/components/storefront/cart-item-controls";
import { siteConfig } from "@/lib/config/site";
import { cn, formatPrice } from "@/lib/utils";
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
  const allPurchasable = cart.lines.every((line) => line.purchasable);
  const shipping =
    cart.lines.length > 0 ? siteConfig.shipping.flatRateMinorUnits : 0;
  const estimatedTotal = cart.subtotal + shipping;

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-10 sm:px-6">
      <h1 className="text-3xl font-semibold tracking-tight">
        Cart{" "}
        <span className="text-base font-normal text-muted-foreground">
          ({cart.itemCount} {cart.itemCount === 1 ? "item" : "items"})
        </span>
      </h1>

      {cart.lines.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 py-20 text-center">
          <ShoppingBag aria-hidden="true" className="size-10 text-muted-foreground" />
          <h2 className="text-xl font-semibold">Your cart is empty</h2>
          <p className="text-muted-foreground">
            Add a few pieces and they will show up here.
          </p>
          <Link href="/products" className={buttonVariants()}>
            Browse products
          </Link>
        </div>
      ) : (
        <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-10">
          <ul className="divide-y divide-border border-t">
            {cart.lines.map((line) => (
              <li key={line.variantId} className="flex gap-4 py-5">
                {line.imageUrl ? (
                  <Image
                    src={line.imageUrl}
                    alt={line.imageAlt ?? ""}
                    width={80}
                    height={80}
                    className="h-20 w-20 shrink-0 rounded-lg bg-muted object-contain p-1"
                  />
                ) : (
                  <div
                    aria-hidden="true"
                    className="h-20 w-20 shrink-0 rounded-lg bg-muted"
                  />
                )}

                <div className="flex min-w-0 flex-1 flex-col gap-2">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0 space-y-1">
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
                        <p className="inline-flex items-center gap-1.5 text-sm text-destructive">
                          <span
                            aria-hidden="true"
                            className="size-1.5 rounded-full bg-destructive"
                          />
                          No longer available
                        </p>
                      )}
                      {line.purchasable &&
                        line.quantity > line.availableQuantity && (
                          <p className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
                            <span
                              aria-hidden="true"
                              className="size-1.5 rounded-full bg-warning"
                            />
                            Only {line.availableQuantity} in stock
                          </p>
                        )}
                    </div>

                    <div className="shrink-0 text-right">
                      <p className="font-semibold">
                        {formatPrice(line.lineTotal)}
                      </p>
                      <p className="text-sm text-muted-foreground">
                        {formatPrice(line.unitPrice)} each
                      </p>
                    </div>
                  </div>

                  <CartItemControls
                    variantId={line.variantId}
                    quantity={line.quantity}
                    purchasable={line.purchasable}
                  />
                </div>
              </li>
            ))}
          </ul>

          <aside className="h-fit space-y-4 self-start rounded-xl border bg-card p-5 lg:sticky lg:top-40">
            <h2 className="text-lg font-semibold">Order summary</h2>
            <dl className="space-y-2 text-sm">
              <div className="flex items-center justify-between gap-4">
                <dt>Subtotal</dt>
                <dd className="font-medium">{formatPrice(cart.subtotal)}</dd>
              </div>
              <div className="flex items-center justify-between gap-4">
                <dt>Shipping</dt>
                <dd className="text-muted-foreground">
                  {formatPrice(shipping)}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 border-t pt-2 text-base font-semibold">
                <dt>Estimated total</dt>
                <dd>{formatPrice(estimatedTotal)}</dd>
              </div>
            </dl>

            {allPurchasable ? (
              <Link
                href="/checkout"
                className={cn(buttonVariants({ size: "lg" }), "w-full")}
              >
                Go to checkout
              </Link>
            ) : (
              <div className="space-y-2">
                <Button size="lg" className="w-full" disabled>
                  Go to checkout
                </Button>
                <p className="text-sm text-destructive">
                  Remove unavailable items to continue.
                </p>
              </div>
            )}

            <Link
              href="/products"
              className="inline-block text-sm text-muted-foreground hover:text-foreground"
            >
              Continue shopping
            </Link>
          </aside>
        </div>
      )}
    </div>
  );
}
