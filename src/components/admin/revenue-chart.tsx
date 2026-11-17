import { formatCompactPrice, formatPrice } from "@/lib/utils";
import type { RevenueSeriesPoint } from "@/modules/admin/services/dashboard-service";

import { RevenueBars } from "./revenue-bars";

function periodLabel(daysAgo: number): string {
  if (daysAgo === 0) {
    return "Today";
  }
  if (daysAgo === 1) {
    return "1 day ago";
  }
  return `${daysAgo} days ago`;
}

/**
 * Round a positive value up to the next 1/2/5 × 10^n so axis ticks land on
 * readable numbers. Zero (or anything non-positive) maps to 0.
 */
export function niceCeil(value: number): number {
  if (value <= 0) {
    return 0;
  }

  const magnitude = 10 ** Math.floor(Math.log10(value));
  const n = value / magnitude;
  const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10;

  return step * magnitude;
}

export function RevenueChart({ series }: { series: RevenueSeriesPoint[] }) {
  const total = series.reduce((sum, point) => sum + point.revenue, 0);
  const maxRevenue = Math.max(...series.map((point) => point.revenue), 0);
  const hasRevenue = series.some((point) => point.revenue > 0);
  const niceMax = niceCeil(maxRevenue * 1.25);
  const best = series.reduce(
    (top, point) => (point.revenue > top.revenue ? point : top),
    series[0],
  );
  const bars = series.map((point) => ({
    key: point.daysAgo,
    heightPct: (point.revenue / niceMax) * 100,
    isZero: point.revenue === 0,
    amount: formatPrice(point.revenue),
    period: periodLabel(point.daysAgo),
    orders: `${point.orderCount} ${point.orderCount === 1 ? "order" : "orders"}`,
  }));

  return (
    <section
      aria-labelledby="revenue-chart-heading"
      className="rounded-lg border bg-card p-4 shadow-sm"
    >
      <div className="flex items-center justify-between gap-4">
        <h2
          id="revenue-chart-heading"
          className="text-lg font-semibold tracking-tight text-foreground"
        >
          Revenue · last 14 days
        </h2>
        <span className="font-semibold tabular-nums text-foreground">
          {formatPrice(total)}
        </span>
      </div>

      {!hasRevenue ? (
        <p className="mt-4 text-sm text-muted-foreground">
          No paid orders in the last 14 days.
        </p>
      ) : (
        <>
          <div aria-hidden="true" className="mt-4 flex gap-3">
            <div className="flex h-44 w-10 shrink-0 flex-col justify-between text-right text-xs leading-none tabular-nums text-muted-foreground sm:w-12">
              <span>{formatCompactPrice(niceMax)}</span>
              <span>{formatCompactPrice(niceMax / 2)}</span>
              <span>{formatCompactPrice(0)}</span>
            </div>
            <div className="min-w-0 flex-1">
              <RevenueBars bars={bars} />
              <div className="mt-2 flex justify-between text-xs text-muted-foreground">
                <span>14 days ago</span>
                <span>7 days ago</span>
                <span>Today</span>
              </div>
            </div>
          </div>
          <p className="mt-3 text-sm text-muted-foreground">
            Best period:{" "}
            <span className="font-medium tabular-nums text-foreground">
              {formatPrice(best.revenue)}
            </span>{" "}
            · {periodLabel(best.daysAgo)} · {best.orderCount}{" "}
            {best.orderCount === 1 ? "order" : "orders"}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Each bar is a rolling 24-hour period.
          </p>
        </>
      )}

      <table className="sr-only">
        <caption>Revenue per 24-hour period, last 14 days</caption>
        <thead>
          <tr>
            <th scope="col">Period</th>
            <th scope="col">Revenue</th>
            <th scope="col">Orders</th>
          </tr>
        </thead>
        <tbody>
          {series.map((point) => (
            <tr key={point.daysAgo}>
              <th scope="row">{periodLabel(point.daysAgo)}</th>
              <td>{formatPrice(point.revenue)}</td>
              <td>{point.orderCount}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
