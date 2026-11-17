"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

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

const FULFILLMENT_SENTENCES: Record<string, string> = {
  pending: "This order is waiting for payment. It can still be cancelled.",
  paid: "Payment received. Mark the order as shipped once it has been sent.",
  shipped: "Mark the order as delivered once the customer has received it.",
  delivered: "This order is delivered. No further actions are available.",
  cancelled: "This order is cancelled. No further actions are available.",
};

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
  const dialogRef = useRef<HTMLDialogElement>(null);

  const isCancellation = status === "pending";
  const isForwardTransition = status === "paid" || status === "shipped";
  const isTerminal = status === "delivered" || status === "cancelled";
  const isActionable = isCancellation || isForwardTransition;

  if (!isActionable && !isTerminal) {
    return null;
  }

  const sentence = FULFILLMENT_SENTENCES[status] ?? "";
  const target = status === "paid" ? "shipped" : "delivered";
  const label = isCancellation
    ? "Cancel Pending Order"
    : status === "paid"
      ? "Mark as Shipped"
      : "Mark as Delivered";
  const dialogTitle = isCancellation
    ? `Cancel order ORD-${orderNumber}?`
    : status === "paid"
      ? `Mark ORD-${orderNumber} as shipped?`
      : `Mark ORD-${orderNumber} as delivered?`;
  const dialogDescription = isCancellation
    ? "This cannot be undone."
    : "Order status only moves forward and cannot be reversed.";
  const fallbackError = isCancellation
    ? "Failed to cancel order."
    : "Failed to update order status.";

  function closeDialog() {
    dialogRef.current?.close();
  }

  function handleDialogClick(event: React.MouseEvent<HTMLDialogElement>) {
    if (event.target === event.currentTarget) {
      closeDialog();
    }
  }

  async function run() {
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

      dialogRef.current?.close();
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
      <p className="text-sm text-muted-foreground">{sentence}</p>
      {isActionable && (
        <>
          <Button
            type="button"
            variant={isCancellation ? "outline" : "default"}
            className={isCancellation ? "text-destructive" : undefined}
            disabled={isPending}
            onClick={() => dialogRef.current?.showModal()}
          >
            {label}
          </Button>
          <dialog
            ref={dialogRef}
            aria-labelledby="order-status-dialog-title"
            className="m-auto w-full max-w-md rounded-xl border bg-background p-6 backdrop:bg-black/40"
            onClick={handleDialogClick}
          >
            <div className="space-y-2">
              <h2
                id="order-status-dialog-title"
                className="text-lg font-semibold"
              >
                {dialogTitle}
              </h2>
              <p className="text-sm text-muted-foreground">
                {dialogDescription}
              </p>
            </div>
            {error !== null && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <div className="mt-4 flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={isPending}
                onClick={closeDialog}
              >
                Go back
              </Button>
              <Button
                type="button"
                variant={isCancellation ? "destructive" : "default"}
                disabled={isPending}
                onClick={() => void run()}
              >
                {label}
              </Button>
            </div>
          </dialog>
          {error !== null && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </>
      )}
      {refreshKey > 0 && <RefreshAfterSuccess key={refreshKey} />}
    </section>
  );
}
