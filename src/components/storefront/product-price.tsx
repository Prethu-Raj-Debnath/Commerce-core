"use client";

import { formatPrice } from "@/lib/utils";

import {
  useProductSelection,
  type ProductSelectionVariant,
} from "./product-selection";

export function VariantAvailability({
  variant,
}: {
  variant: Pick<ProductSelectionVariant, "inStock" | "lowStock">;
}) {
  const label = !variant.inStock
    ? "Out of stock"
    : variant.lowStock
      ? "Low stock"
      : "In stock";
  const dotClass = !variant.inStock
    ? "bg-destructive"
    : variant.lowStock
      ? "bg-warning"
      : "bg-success";

  return (
    <span className="inline-flex items-center gap-1.5 text-sm font-medium text-foreground">
      <span aria-hidden="true" className={`size-2 rounded-full ${dotClass}`} />
      {label}
    </span>
  );
}

export function ProductPrice() {
  const { selectedVariant } = useProductSelection();

  if (!selectedVariant) {
    return null;
  }

  return (
    <div className="space-y-1">
      <p className="text-2xl font-semibold">
        {formatPrice(selectedVariant.price)}
      </p>
      <VariantAvailability variant={selectedVariant} />
    </div>
  );
}
