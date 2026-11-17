"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";

export type RevenueBar = {
  key: number;
  heightPct: number;
  isZero: boolean;
  amount: string;
  period: string;
  orders: string;
};

/**
 * Anchor for the detail card: near the plot edges it hugs that edge so it
 * cannot overflow the column; otherwise it is centred on the bar. "start" wins
 * over "end" when both apply (narrow plots).
 */
export function tooltipPlacement(
  index: number,
  count: number,
): "start" | "end" | "center" {
  if (index < 3) {
    return "start";
  }
  if (index >= count - 3) {
    return "end";
  }
  return "center";
}

export function RevenueBars({ bars }: { bars: RevenueBar[] }) {
  const [selected, setSelected] = useState<number | null>(null);
  const [hovered, setHovered] = useState<number | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (selected === null) {
      return;
    }

    function handlePointerDown(event: PointerEvent) {
      const root = rootRef.current;
      if (root === null || !root.contains(event.target as Node)) {
        setSelected(null);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setSelected(null);
      }
    }

    function handleDismiss() {
      setSelected(null);
    }

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    window.addEventListener("scroll", handleDismiss, {
      capture: true,
      passive: true,
    });
    window.addEventListener("resize", handleDismiss);

    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("scroll", handleDismiss, true);
      window.removeEventListener("resize", handleDismiss);
    };
  }, [selected]);

  const active = hovered ?? selected;
  const count = bars.length;
  const activeBar = active === null ? null : bars[active];
  const placement = active === null ? null : tooltipPlacement(active, count);
  const bottom =
    activeBar === null
      ? undefined
      : `calc(${activeBar.isZero ? 0 : activeBar.heightPct}% + 8px)`;

  let tooltipStyle: CSSProperties | undefined;
  if (active !== null && activeBar !== null && placement !== null) {
    if (placement === "start") {
      tooltipStyle = { bottom, left: `${(active / count) * 100}%` };
    } else if (placement === "end") {
      tooltipStyle = {
        bottom,
        right: `${((count - 1 - active) / count) * 100}%`,
      };
    } else {
      tooltipStyle = {
        bottom,
        left: `${((active + 0.5) / count) * 100}%`,
        transform: "translateX(-50%)",
      };
    }
  }

  return (
    <div ref={rootRef} className="relative h-44">
      <div className="pointer-events-none absolute inset-0 flex flex-col justify-between">
        <div className="border-t border-border/70" />
        <div className="border-t border-border/70" />
        <div className="border-t border-border/70" />
      </div>

      <div className="relative flex h-full items-end gap-1">
        {bars.map((bar, index) => (
          <button
            key={bar.key}
            type="button"
            tabIndex={-1}
            onClick={() => setSelected(selected === index ? null : index)}
            onPointerEnter={(event) => {
              if (event.pointerType === "mouse" || event.pointerType === "pen") {
                setHovered(index);
              }
            }}
            onPointerLeave={(event) => {
              if (event.pointerType === "mouse" || event.pointerType === "pen") {
                setHovered(null);
              }
            }}
            className="group flex h-full flex-1 cursor-pointer items-end rounded-sm outline-none"
          >
            {bar.isZero ? (
              <div className="w-full bg-border" style={{ height: "2px" }} />
            ) : (
              <div
                className={`w-full rounded-t transition-colors${
                  active === index
                    ? " bg-primary"
                    : active === null
                      ? " bg-primary group-hover:bg-primary/80"
                      : " bg-primary/50"
                }`}
                style={{ height: `${bar.heightPct}%` }}
              />
            )}
          </button>
        ))}

        {active !== null && activeBar !== null && (
          <div
            className="pointer-events-none absolute z-10 whitespace-nowrap rounded-md border bg-card px-2.5 py-1.5 text-left shadow-md"
            style={tooltipStyle}
          >
            <p className="text-sm font-semibold tabular-nums text-foreground">
              {activeBar.amount}
            </p>
            <p className="text-xs text-muted-foreground">
              {activeBar.period} · {activeBar.orders}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
