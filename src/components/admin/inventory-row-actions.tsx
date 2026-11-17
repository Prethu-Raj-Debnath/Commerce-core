"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

async function readErrorMessage(response: Response): Promise<string> {
  try {
    const payload: unknown = await response.json();
    if (isRecord(payload) && isRecord(payload.error)) {
      const message = payload.error.message;
      if (typeof message === "string") {
        return message;
      }
    }
  } catch {
    return "Unable to update inventory.";
  }
  return "Unable to update inventory.";
}

function RefreshAfterSuccess() {
  const router = useRouter();

  useEffect(() => {
    router.refresh();
  }, [router]);

  return null;
}

export function InventoryRowActions({
  variantId,
  sku,
  initialQuantity,
  initialThreshold,
}: {
  variantId: string;
  sku: string;
  initialQuantity: number;
  initialThreshold: number;
}) {
  const [quantity, setQuantity] = useState(String(initialQuantity));
  const [threshold, setThreshold] = useState(String(initialThreshold));
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  async function update(body: Record<string, number>) {
    if (isPending) {
      return;
    }

    setIsPending(true);
    setError(null);
    try {
      const response = await fetch(
        `/api/admin/variants/${variantId}/inventory`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
      );
      if (!response.ok) {
        setError(await readErrorMessage(response));
        return;
      }
      setRefreshKey((key) => key + 1);
    } catch {
      setError("Unable to update inventory.");
    } finally {
      setIsPending(false);
    }
  }

  function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void update({
      quantity: Number(quantity),
      lowStockThreshold: Number(threshold),
    });
  }

  return (
    <div className="space-y-2">
      <form onSubmit={save} className="flex flex-wrap items-end gap-2">
        <div className="grid gap-1">
          <label
            htmlFor={`quantity-${variantId}`}
            className="text-xs text-muted-foreground"
          >
            Stock
          </label>
          <Input
            id={`quantity-${variantId}`}
            type="number"
            min={0}
            step={1}
            value={quantity}
            onChange={(event) => setQuantity(event.target.value)}
            disabled={isPending}
            aria-label={`Quantity for ${sku}`}
            className="w-24"
          />
        </div>
        <div className="grid gap-1">
          <label
            htmlFor={`threshold-${variantId}`}
            className="text-xs text-muted-foreground"
          >
            Alert at
          </label>
          <Input
            id={`threshold-${variantId}`}
            type="number"
            min={0}
            step={1}
            value={threshold}
            onChange={(event) => setThreshold(event.target.value)}
            disabled={isPending}
            aria-label={`Low-stock threshold for ${sku}`}
            className="w-24"
          />
        </div>
        <Button type="submit" disabled={isPending}>
          Save
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={isPending}
          onClick={() => void update({ delta: -1 })}
          aria-label={`Remove one unit from ${sku}`}
        >
          -1
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={isPending}
          onClick={() => void update({ delta: 1 })}
          aria-label={`Add one unit to ${sku}`}
        >
          +1
        </Button>
      </form>
      {error !== null && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {refreshKey > 0 && <RefreshAfterSuccess key={refreshKey} />}
    </div>
  );
}
