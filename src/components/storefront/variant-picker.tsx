"use client";

import Image from "next/image";

import { formatPrice } from "@/lib/utils";

import { VariantAvailability } from "./product-price";
import { useProductSelection } from "./product-selection";

export function VariantPicker() {
  const { variants, selectedVariant, selectVariant } = useProductSelection();

  if (variants.length <= 1) {
    return null;
  }

  return (
    <fieldset className="space-y-3">
      <legend className="text-base font-semibold">Choose a variant</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {variants.map((variant) => (
          <label
            key={variant.id}
            className={`flex cursor-pointer items-center gap-3 rounded-lg border p-3 has-[:checked]:border-primary has-[:checked]:ring-1 has-[:checked]:ring-primary has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50 ${
              variant.inStock ? "" : "cursor-not-allowed opacity-50"
            }`}
          >
            <input
              type="radio"
              name="variant"
              value={variant.id}
              checked={selectedVariant?.id === variant.id}
              onChange={() => selectVariant(variant.id)}
              disabled={!variant.inStock}
              className="sr-only"
            />
            {variant.imageUrl && (
              <Image
                src={variant.imageUrl}
                alt=""
                width={48}
                height={48}
                className="h-12 w-12 shrink-0 rounded-md bg-muted object-contain"
              />
            )}
            <span className="min-w-0 space-y-1">
              <span className="block font-medium">{variant.label}</span>
              <span className="block text-sm">{formatPrice(variant.price)}</span>
              {!variant.inStock || variant.lowStock ? (
                <VariantAvailability variant={variant} />
              ) : null}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
