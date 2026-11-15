import type { Metadata } from "next";
import Link from "next/link";

import { AdminForbidden } from "@/components/admin/admin-forbidden";
import { InventoryRowActions } from "@/components/admin/inventory-row-actions";
import { PageHeader } from "@/components/admin/page-header";
import { StatusBadge } from "@/components/admin/status-badge";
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

  return (
    <div className="space-y-8">
      <PageHeader
        title="Inventory"
        description="Review stock levels and adjust inventory for each variant."
      />

      <form method="get" className="flex flex-wrap items-center gap-3">
        <label className="sr-only" htmlFor="inventory-search">
          Search by SKU or product name
        </label>
        <input
          id="inventory-search"
          name="search"
          defaultValue={search}
          placeholder="Search SKU or product name"
          className="h-9 min-w-64 rounded-md border bg-background px-3 text-sm"
        />
        {lowStock && <input type="hidden" name="lowStock" value="true" />}
        <button
          type="submit"
          className="h-9 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground"
        >
          Search
        </button>
        <Link
          href={filterHref(search, !lowStock)}
          className="text-sm font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          {lowStock ? "All Variants" : "Low Stock Only"}
        </Link>
      </form>

      <div className="overflow-x-auto rounded-lg border bg-card shadow-sm">
        <table className="w-full text-left text-sm">
          <thead className="border-b bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th scope="col" className="px-4 py-3 font-medium">SKU</th>
              <th scope="col" className="px-4 py-3 font-medium">Product</th>
              <th scope="col" className="px-4 py-3 font-medium">Options</th>
              <th scope="col" className="px-4 py-3 font-medium">Status</th>
              <th scope="col" className="px-4 py-3 text-right font-medium">Current Stock / Threshold</th>
              <th scope="col" className="px-4 py-3 font-medium">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {items.map((item) => (
              <tr key={item.variantId}>
                <td className="px-4 py-3 font-mono text-xs text-foreground">
                  {item.sku}
                </td>
                <td className="px-4 py-3">
                  <Link
                    href={`/admin/products/${item.productId}`}
                    className="font-medium text-foreground underline-offset-4 hover:underline"
                  >
                    {item.productName}
                  </Link>
                  <span className="ml-2">
                    <StatusBadge
                      tone={
                        item.productStatus === "published"
                          ? "success"
                          : "neutral"
                      }
                    >
                      {item.productStatus === "published"
                        ? "Published"
                        : "Draft"}
                    </StatusBadge>
                  </span>
                </td>
                <td className="px-4 py-3 text-muted-foreground">
                  {item.optionLabel ?? "Default"}
                </td>
                <td className="px-4 py-3">
                  <StatusBadge tone={item.isLowStock ? "warning" : "success"}>
                    {item.isLowStock ? "Low Stock" : "In Stock"}
                  </StatusBadge>
                </td>
                <td className="px-4 py-3 text-right tabular-nums text-foreground">
                  {item.quantity} / {item.lowStockThreshold}
                </td>
                <td className="px-4 py-3">
                  <InventoryRowActions
                    variantId={item.variantId}
                    sku={item.sku}
                    initialQuantity={item.quantity}
                    initialThreshold={item.lowStockThreshold}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
