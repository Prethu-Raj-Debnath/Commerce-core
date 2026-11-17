import { formatCompactPrice, formatPrice } from "@/lib/utils";
import type { RevenueSeriesPoint } from "@/modules/admin/services/dashboard-service";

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
  const niceMax = niceCeil(maxRevenue);
  const best = series.reduce(
    (top, point) => (point.revenue > top.revenue ? point : top),
    series[0],
  );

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
            <div className="flex h-40 w-10 shrink-0 flex-col justify-between text-right text-xs leading-none tabular-nums text-muted-foreground sm:w-12">
              <span>{formatCompactPrice(niceMax)}</span>
              <span>{formatCompactPrice(niceMax / 2)}</span>
              <span>{formatCompactPrice(0)}</span>
            </div>
            <div className="min-w-0 flex-1">
              <div className="relative h-40">
                <div className="pointer-events-none absolute inset-0 flex flex-col justify-between">
                  <div className="border-t border-border/70" />
                  <div className="border-t border-border/70" />
                  <div className="border-t border-border/70" />
                </div>
                <div className="relative flex h-full items-end gap-1">
                  {series.map((point) => {
                    const label = `${periodLabel(point.daysAgo)}: ${formatPrice(point.revenue)} · ${point.orderCount} ${point.orderCount === 1 ? "order" : "orders"}`;

                    return (
                      <div
                        key={point.daysAgo}
                        title={label}
                        className="flex h-full flex-1 items-end"
                      >
                        {point.revenue === 0 ? (
                          <div
                            className="w-full bg-border"
                            style={{ height: "2px" }}
                          />
                        ) : (
                          <div
                            className="w-full rounded-t bg-primary"
                            style={{
                              height: `${(point.revenue / niceMax) * 100}%`,
                            }}
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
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
