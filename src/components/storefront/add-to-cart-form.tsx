"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export type AddToCartVariant = {
  id: string;
  label: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Only the error message survives — raw server bodies are never rendered. */
async function readServerMessage(response: Response): Promise<string | null> {
  try {
    const payload: unknown = await response.json();
    if (isRecord(payload) && isRecord(payload.error)) {
      const message = payload.error.message;
      return typeof message === "string" ? message : null;
    }
  } catch {
    return null;
  }
  return null;
}

function mapError(status: number, serverMessage: string | null): string {
  if (status === 404) {
    return "This product is no longer available.";
  }
  if (status === 422) {
    return serverMessage ?? "Something went wrong. Try again.";
  }
  if (status === 400) {
    return "Please enter a quantity between 1 and 999.";
  }
  return "Something went wrong. Try again.";
}

/**
 * Mounted only after a successful client mutation. Keeping `useRouter` in a
 * component that is absent from the initial tree means the form can be
 * server-rendered (and rendered in tests) without an app-router context.
 */
function RefreshAfterSuccess() {
  const router = useRouter();

  useEffect(() => {
    router.refresh();
  }, [router]);

  return null;
}

/**
 * Add-to-cart form (DEC-036). Receives only the variants the product page
 * already determined are in stock — it neither recomputes availability nor
 * formats option labels. It sends only the variant id and quantity; prices are
 * never computed or submitted.
 */
export function AddToCartForm({
  variants,
}: {
  variants: AddToCartVariant[];
}) {
  const [variantId, setVariantId] = useState(variants[0]?.id ?? "");
  const [quantity, setQuantity] = useState("1");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  if (variants.length === 0) {
    return <Button disabled>Out of stock</Button>;
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) {
      return;
    }

    const parsed = Number(quantity);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 999) {
      setError("Please enter a quantity between 1 and 999.");
      return;
    }

    setPending(true);
    setError(null);
    setAdded(false);

    try {
      const response = await fetch("/api/cart/items", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ variantId, quantity: parsed }),
      });

      if (!response.ok) {
        setError(mapError(response.status, await readServerMessage(response)));
        return;
      }

      setAdded(true);
      setRefreshKey((key) => key + 1);
    } catch {
      setError("Something went wrong. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      {variants.length > 1 && (
        <div className="space-y-1">
          <label htmlFor="cart-variant" className="text-sm font-medium">
            Variant
          </label>
          <select
            id="cart-variant"
            value={variantId}
            onChange={(event) => setVariantId(event.target.value)}
            disabled={pending}
            className="h-10 w-full rounded-lg border  bg-transparent px-3 py-1 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {variants.map((variant) => (
              <option key={variant.id} value={variant.id}>
                {variant.label}
              </option>
            ))}
          </select>
        </div>
      )}

      <div className="space-y-1">
        <label htmlFor="cart-quantity" className="text-sm font-medium">
          Quantity
        </label>
        <Input
          id="cart-quantity"
          type="number"
          min={1}
          max={999}
          value={quantity}
          onChange={(event) => setQuantity(event.target.value)}
          disabled={pending}
          className="w-24"
        />
      </div>

      <Button type="submit" size="lg" className="w-full" disabled={pending}>
        Add to cart
      </Button>

      {error !== null && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      <p aria-live="polite" className="text-sm text-muted-foreground">
        {added ? (
          <>
            Added to cart.{" "}
            <Link href="/cart" className="underline hover:text-foreground">
              View cart
            </Link>
            .
          </>
        ) : null}
      </p>

      {refreshKey > 0 && <RefreshAfterSuccess key={refreshKey} />}
    </form>
  );
}
