"use client";

import { Minus, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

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
    return "This item is no longer in your cart.";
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
 * component that is absent from the initial tree means the controls can be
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
 * Per-line cart controls (DEC-036). Unavailable lines deliberately render only
 * the remove button — the page decides that via `purchasable`. Only the
 * quantity is ever sent; prices stay server-owned.
 */
export function CartItemControls({
  variantId,
  quantity,
  purchasable,
}: {
  variantId: string;
  quantity: number;
  purchasable: boolean;
}) {
  const [quantityInput, setQuantityInput] = useState(String(quantity));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  async function send(
    method: "PATCH" | "DELETE",
    body?: { quantity: number },
  ): Promise<void> {
    setPending(true);
    setError(null);

    try {
      const response = await fetch(`/api/cart/items/${variantId}`, {
        method,
        headers: { "content-type": "application/json" },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });

      if (!response.ok) {
        setError(mapError(response.status, await readServerMessage(response)));
        return;
      }

      setRefreshKey((key) => key + 1);
    } catch {
      setError("Something went wrong. Try again.");
    } finally {
      setPending(false);
    }
  }

  function commit(next: number) {
    if (pending) {
      return;
    }
    if (!Number.isInteger(next) || next < 1 || next > 999) {
      setError("Please enter a quantity between 1 and 999.");
      return;
    }

    setQuantityInput(String(next));
    void send("PATCH", { quantity: next });
  }

  function commitInput() {
    const parsed = Number(quantityInput);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 999) {
      setError("Please enter a quantity between 1 and 999.");
      return;
    }
    if (parsed === quantity) {
      return;
    }
    commit(parsed);
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    commitInput();
  }

  const parsedInput = Number(quantityInput);
  const inputValid =
    Number.isInteger(parsedInput) && parsedInput >= 1 && parsedInput <= 999;
  const stepperBase = inputValid ? parsedInput : quantity;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {purchasable && (
          <form onSubmit={handleSubmit} className="flex items-center gap-1">
            <label htmlFor={`quantity-${variantId}`} className="sr-only">
              Quantity
            </label>
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label="Decrease quantity"
              disabled={pending || stepperBase <= 1}
              onClick={() => commit(stepperBase - 1)}
            >
              <Minus aria-hidden="true" className="size-4" />
            </Button>
            <Input
              id={`quantity-${variantId}`}
              type="number"
              min={1}
              max={999}
              value={quantityInput}
              onChange={(event) => setQuantityInput(event.target.value)}
              onBlur={commitInput}
              disabled={pending}
              className="w-14 text-center"
            />
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label="Increase quantity"
              disabled={pending || stepperBase >= 999}
              onClick={() => commit(stepperBase + 1)}
            >
              <Plus aria-hidden="true" className="size-4" />
            </Button>
          </form>
        )}

        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={pending}
          onClick={() => {
            if (!pending) {
              void send("DELETE");
            }
          }}
          className="text-muted-foreground hover:text-destructive"
        >
          <Trash2 aria-hidden="true" className="size-4" />
          Remove
        </Button>
      </div>

      {error !== null && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      {refreshKey > 0 && <RefreshAfterSuccess key={refreshKey} />}
    </div>
  );
}
