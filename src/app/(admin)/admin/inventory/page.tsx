import type { Metadata } from "next";
import Link from "next/link";

import { AdminForbidden } from "@/components/admin/admin-forbidden";
import { InventoryRowActions } from "@/components/admin/inventory-row-actions";
import { PageHeader } from "@/components/admin/page-header";
import { StatusBadge } from "@/components/admin/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { authorizeAdminPage } from "@/lib/auth/server";
import { db } from "@/lib/db/client";
import { listAdminInventory } from "@/modules/admin/services/inventory-admin-service";

export const metadata: Metadata = {
  title: "Inventory | Commerce-Core Admin",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

type InventoryPageProps = {
  searchParams: Promise<{
    search?: string | string[];
    lowStock?: string | string[];
  }>;
};

function filterHref(search: string | undefined, lowStock: boolean): string {
  const params = new URLSearchParams();
  if (search) {
    params.set("search", search);
  }
  if (lowStock) {
    params.set("lowStock", "true");
  }
  const query = params.toString();
  return query ? `/admin/inventory?${query}` : "/admin/inventory";
}

export default async function AdminInventoryPage({
  searchParams,
}: InventoryPageProps) {
  const auth = await authorizeAdminPage("/admin/inventory");
  if (!auth.authorized) return <AdminForbidden />;

  const params = await searchParams;
  const search = typeof params.search === "string" ? params.search : undefined;
  const lowStock = params.lowStock === "true";
  const items = await listAdminInventory(db, {
    search,
    lowStockOnly: lowStock,
  });
  const hasFilters = search !== undefined || lowStock;

  return (
    <div className="space-y-8">
      <PageHeader
        title="Inventory"
        description="Review stock levels and adjust inventory for each variant."
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <form
            method="get"
            action="/admin/inventory"
            role="search"
            className="flex w-full gap-2 sm:w-auto"
          >
            {lowStock && <input type="hidden" name="lowStock" value="true" />}
            <Input
              type="search"
              name="search"
              defaultValue={search}
              placeholder="Search SKU or product name"
              aria-label="Search by SKU or product name"
              className="sm:w-72"
            />
            <Button type="submit" variant="outline">
              Search
            </Button>
          </form>

          <nav aria-label="Filter inventory by stock">
            <ul className="flex flex-wrap gap-2 text-sm">
              <li>
                <Link
                  href={filterHref(search, false)}
                  aria-current={lowStock ? undefined : "page"}
                  className={`inline-flex items-center rounded-full px-3 py-1 font-medium ${
                    lowStock
                      ? "border bg-card text-muted-foreground hover:text-foreground"
                      : "bg-primary text-primary-foreground"
                  }`}
                >
                  All variants
                </Link>
              </li>
              <li>
                <Link
                  href={filterHref(search, true)}
                  aria-current={lowStock ? "page" : undefined}
                  className={`inline-flex items-center rounded-full px-3 py-1 font-medium ${
                    lowStock
                      ? "bg-primary text-primary-foreground"
                      : "border bg-card text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Low stock
                </Link>
              </li>
            </ul>
          </nav>
        </div>

        <p className="text-sm text-muted-foreground">
          {items.length} {items.length === 1 ? "variant" : "variants"}
        </p>
      </div>

      {items.length === 0 ? (
        <p className="rounded-lg border bg-card p-6 text-sm text-muted-foreground">
          {hasFilters
            ? "No variants match your search."
            : "No inventory yet."}
        </p>
      ) : (
        <ul className="divide-y rounded-lg border bg-card shadow-sm">
          {items.map((item) => (
            <li
              key={item.variantId}
              className="grid gap-3 p-4 md:grid-cols-[minmax(0,1fr)_auto_auto] md:items-center md:gap-6"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    href={`/admin/products/${item.productId}`}
                    className="font-medium text-foreground underline-offset-4 hover:underline"
                  >
                    {item.productName}
                  </Link>
                  <StatusBadge
                    tone={
                      item.productStatus === "published" ? "success" : "neutral"
                    }
                  >
                    {item.productStatus === "published" ? "Published" : "Draft"}
                  </StatusBadge>
                </div>
                <p className="text-xs text-muted-foreground">
                  {item.optionLabel ?? "Default"} ·{" "}
                  <span className="font-mono">{item.sku}</span>
                </p>
              </div>

              <div>
                <StatusBadge
                  tone={
                    item.quantity <= 0
                      ? "danger"
                      : item.isLowStock
                        ? "warning"
                        : "success"
                  }
                >
                  {item.quantity <= 0
                    ? "Out of stock"
                    : item.isLowStock
                      ? "Low stock"
                      : "In stock"}
                </StatusBadge>
                <p className="text-sm tabular-nums">
                  {item.quantity} in stock · alert at {item.lowStockThreshold}
                </p>
              </div>

              <InventoryRowActions
                key={`${item.variantId}-${item.quantity}-${item.lowStockThreshold}`}
                variantId={item.variantId}
                sku={item.sku}
                initialQuantity={item.quantity}
                initialThreshold={item.lowStockThreshold}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
