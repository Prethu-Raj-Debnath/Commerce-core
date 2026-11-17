import type { ReactNode } from "react";

import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

type FormFieldProps = {
  label: string;
  htmlFor: string;
  required?: boolean;
  hint?: string;
  error?: string;
  counter?: { current: number; max: number };
  children: ReactNode;
};

export function FormField({
  label,
  htmlFor,
  required,
  hint,
  error,
  counter,
  children,
}: FormFieldProps) {
  return (
    <div className="grid gap-1.5">
      <div className="flex min-h-6 items-end justify-between gap-2">
        <Label htmlFor={htmlFor}>
          <span>
            {label}
            {required && (
              <span aria-hidden="true" className="ml-0.5 text-destructive">
                *
              </span>
            )}
          </span>
        </Label>
        {counter && (
          <span
            className={cn(
              "text-xs",
              counter.current > counter.max
                ? "text-destructive"
                : "text-muted-foreground",
            )}
          >
            {counter.current}/{counter.max}
          </span>
        )}
      </div>
      {children}
      {hint && (
        <p id={`${htmlFor}-hint`} className="text-sm text-muted-foreground">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${htmlFor}-error`} role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

export function describedBy(
  id: string,
  { hint, error }: { hint?: string; error?: string },
): string | undefined {
  const ids = [hint && `${id}-hint`, error && `${id}-error`].filter(
    (value): value is string => Boolean(value),
  );

  return ids.length > 0 ? ids.join(" ") : undefined;
}
