"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Only the error message survives — raw server bodies are never rendered. */
async function readErrorMessage(
  response: Response,
  fallback: string,
): Promise<string> {
  try {
    const payload: unknown = await response.json();
    if (isRecord(payload) && isRecord(payload.error)) {
      const message = payload.error.message;
      if (typeof message === "string") {
        return message;
      }
    }
  } catch {
    return fallback;
  }
  return fallback;
}

/**
 * Mounted only after a successful mutation. Keeping `useRouter` in a component
 * that is absent from the initial tree means this card can be server-rendered
 * (and rendered in tests) without an app-router context.
 */
function RefreshAfterSuccess() {
  const router = useRouter();

  useEffect(() => {
    router.refresh();
  }, [router]);

  return null;
}

/**
 * Fulfillment actions for one order (DEC-036, DEC-040).
 *
 * Mutations go through the thin `PATCH /api/admin/orders/[orderNumber]/status`
 * Route Handler; this component never talks to the database. Only the two
 * legal forward transitions are offered, and the button is disabled while a
 * request is in flight.
 */
export function OrderStatusActions({
  orderNumber,
  status,
}: {
  orderNumber: number;
  status: string;
}) {
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  if (status !== "pending" && status !== "paid" && status !== "shipped") {
    return null;
  }

  const isCancellation = status === "pending";
  const target = status === "paid" ? "shipped" : "delivered";
  const label = isCancellation
    ? "Cancel Pending Order"
    : status === "paid"
      ? "Mark as Shipped"
      : "Mark as Delivered";
  const fallbackError = isCancellation
    ? "Failed to cancel order."
    : "Failed to update order status.";

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isPending) {
      return;
    }

    setIsPending(true);
    setError(null);

    try {
      const response = isCancellation
        ? await fetch(`/api/admin/orders/${orderNumber}/cancel`, {
            method: "POST",
          })
        : await fetch(`/api/admin/orders/${orderNumber}/status`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ status: target }),
          });

      if (!response.ok) {
        setError(await readErrorMessage(response, fallbackError));
        return;
      }

      setRefreshKey((key) => key + 1);
    } catch {
      setError(fallbackError);
    } finally {
      setIsPending(false);
    }
  }

  return (
    <section
      aria-labelledby="fulfillment-heading"
      className="space-y-3 rounded-lg border bg-card p-4 shadow-sm"
    >
      <h2
        id="fulfillment-heading"
        className="text-lg font-semibold tracking-tight text-foreground"
      >
        Fulfillment
      </h2>
      <form onSubmit={handleSubmit}>
        <Button
          type="submit"
          disabled={isPending}
          variant={isCancellation ? "destructive" : "default"}
        >
          {label}
        </Button>
      </form>
      {error !== null && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {refreshKey > 0 && <RefreshAfterSuccess key={refreshKey} />}
    </section>
  );
}
