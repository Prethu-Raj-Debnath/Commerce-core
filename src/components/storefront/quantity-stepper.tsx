"use client";

import { Minus, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/**
 * Presentational quantity control. It neither validates nor sends anything —
 * the value is a string owned by the caller, and the +/- buttons clamp to the
 * allowed range. A non-numeric or out-of-range value falls back to `min` for
 * the button maths while the raw string is still shown in the input.
 */
export function QuantityStepper({
  id,
  value,
  onChange,
  min = 1,
  max = 999,
  disabled,
}: {
  id: string;
  value: string;
  onChange: (next: string) => void;
  min?: number;
  max?: number;
  disabled?: boolean;
}) {
  const parsed = Number(value);
  const valid = Number.isInteger(parsed) && parsed >= min && parsed <= max;
  const current = valid ? parsed : min;

  return (
    <div className="inline-flex items-center gap-1">
      <Button
        type="button"
        variant="outline"
        size="icon"
        aria-label="Decrease quantity"
        disabled={disabled || current <= min}
        onClick={() => onChange(String(Math.max(min, current - 1)))}
      >
        <Minus aria-hidden="true" className="size-4" />
      </Button>

      <Input
        id={id}
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        className="w-16 text-center [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
      />

      <Button
        type="button"
        variant="outline"
        size="icon"
        aria-label="Increase quantity"
        disabled={disabled || current >= max}
        onClick={() =>
          onChange(String(valid ? Math.min(max, current + 1) : min))
        }
      >
        <Plus aria-hidden="true" className="size-4" />
      </Button>
    </div>
  );
}
