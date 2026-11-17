import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export type StatusTone = "success" | "warning" | "info" | "danger" | "neutral";

const BASE_CLASSES =
  "inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium";

const TONE_CLASSES: Record<StatusTone, string> = {
  success: "bg-success-soft text-success-soft-foreground",
  warning: "bg-warning-soft text-warning-soft-foreground",
  info: "bg-info-soft text-info-soft-foreground",
  danger: "bg-destructive/10 text-destructive",
  neutral: "bg-muted text-muted-foreground",
};

export function StatusBadge({
  tone,
  children,
}: {
  tone: StatusTone;
  children: ReactNode;
}) {
  return (
    <span className={cn(BASE_CLASSES, TONE_CLASSES[tone])}>{children}</span>
  );
}

const ORDER_STATUS: Record<string, { tone: StatusTone; label: string }> = {
  pending: { tone: "warning", label: "Pending" },
  paid: { tone: "success", label: "Paid" },
  shipped: { tone: "info", label: "Shipped" },
  delivered: { tone: "success", label: "Delivered" },
  cancelled: { tone: "danger", label: "Cancelled" },
};

export function OrderStatusBadge({ status }: { status: string }) {
  const known = ORDER_STATUS[status];

  return (
    <StatusBadge tone={known?.tone ?? "neutral"}>
      {known?.label ?? status}
    </StatusBadge>
  );
}
