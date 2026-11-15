import { formatPrice } from "@/lib/utils";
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

export function RevenueChart({ series }: { series: RevenueSeriesPoint[] }) {
  const total = series.reduce((sum, point) => sum + point.revenue, 0);
  const maxRevenue = Math.max(...series.map((point) => point.revenue), 0);
  const hasRevenue = series.some((point) => point.revenue > 0);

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
          <div aria-hidden="true" className="mt-4 flex h-40 items-end gap-1">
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
                        height: `${Math.max((point.revenue / maxRevenue) * 100, 0)}%`,
                      }}
                    />
                  )}
                </div>
              );
            })}
          </div>
          <div className="mt-2 flex justify-between text-xs text-muted-foreground">
            <span>14 days ago</span>
            <span>7 days ago</span>
            <span>Today</span>
          </div>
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
