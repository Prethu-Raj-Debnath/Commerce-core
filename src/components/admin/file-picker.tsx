"use client";

import { Upload } from "lucide-react";
import type { ChangeEvent } from "react";

import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type FilePickerProps = {
  id: string;
  name?: string;
  accept?: string;
  disabled?: boolean;
  busy?: boolean;
  onChange?: (event: ChangeEvent<HTMLInputElement>) => void;
  label?: string;
  helperText?: string;
};

export function FilePicker({
  id,
  name,
  accept,
  disabled,
  busy,
  onChange,
  label = "Choose file",
  helperText,
}: FilePickerProps) {
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-dashed border-input bg-muted/30 p-4">
      <input
        type="file"
        id={id}
        name={name}
        accept={accept}
        disabled={disabled}
        onChange={onChange}
        className="peer sr-only"
      />
      <label
        htmlFor={id}
        className={cn(
          buttonVariants({ variant: "outline" }),
          "w-fit cursor-pointer peer-focus-visible:border-ring peer-focus-visible:ring-3 peer-focus-visible:ring-ring/50",
          disabled && "pointer-events-none opacity-50",
        )}
      >
        <Upload aria-hidden="true" className="size-4" />
        {busy ? "Uploading…" : label}
      </label>
      {helperText && (
        <p className="text-xs text-muted-foreground">{helperText}</p>
      )}
    </div>
  );
}
