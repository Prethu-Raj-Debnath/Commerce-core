"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ORDER_LOOKUP_GENERIC_MESSAGE } from "@/modules/orders/lookup";

/**
 * Guest order-link lookup form (DEC-054).
 *
 * Every completed request shows the same message, whether the order matched,
 * did not match, or the request itself failed. The page must never become a
 * way to confirm that an order number and email pair exists.
 */
export function OrderLookupForm() {
  const [orderNumber, setOrderNumber] = useState("");
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function handleSubmit(
    event: React.FormEvent<HTMLFormElement>,
  ): Promise<void> {
    event.preventDefault();
    if (submitting) {
      return;
    }

    setSubmitting(true);
    setMessage(null);

    try {
      await fetch("/api/orders/resend-link", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ orderNumber, email }),
      });
    } catch {
      // Deliberately no distinct error state: a network failure must not
      // become a different-looking outcome from a non-match.
    } finally {
      setSubmitting(false);
      setMessage(ORDER_LOOKUP_GENERIC_MESSAGE);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <div className="space-y-1">
        <label htmlFor="order-lookup-number" className="text-sm font-medium">
          Order number
        </label>
        <Input
          id="order-lookup-number"
          type="text"
          inputMode="numeric"
          autoComplete="off"
          required
          pattern="[0-9]*"
          value={orderNumber}
          onChange={(event) => setOrderNumber(event.target.value)}
          disabled={submitting}
        />
        <p className="text-sm text-muted-foreground">
          The number from your order, for example 1001.
        </p>
      </div>

      <div className="space-y-1">
        <label htmlFor="order-lookup-email" className="text-sm font-medium">
          Email
        </label>
        <Input
          id="order-lookup-email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          disabled={submitting}
        />
      </div>

      {message !== null && (
        <p role="status" aria-live="polite" className="text-sm">
          {message}
        </p>
      )}

      <Button type="submit" disabled={submitting}>
        Email me the link
      </Button>
    </form>
  );
}
