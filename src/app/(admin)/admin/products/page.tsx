import type { Metadata } from "next";
import Link from "next/link";

import { AdminForbidden } from "@/components/admin/admin-forbidden";
import { authorizeAdminPage } from "@/lib/auth/server";
import { formatPrice } from "@/lib/utils";
import * as productService from "@/modules/catalog/services/product-service";

export const metadata: Metadata = {
  title: "Products | Commerce-Core Admin",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function AdminProductsPage() {
  const auth = await authorizeAdminPage("/admin/products");
  if (!auth.authorized) return <AdminForbidden />;

  const products = await productService.listProducts();

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            Products
          </h1>
          <p className="text-sm text-muted-foreground">
            Create and maintain your catalog products.
          </p>
        </div>
        <Link
          href="/admin/products/new"
          className="rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground"
        >
          New Product
        </Link>
      </header>

      <div className="overflow-x-auto rounded-lg border bg-card shadow-sm">
        <table className="w-full text-left text-sm">
          <thead className="border-b bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th scope="col" className="px-4 py-3 font-medium">Name</th>
              <th scope="col" className="px-4 py-3 font-medium">Slug</th>
              <th scope="col" className="px-4 py-3 font-medium">Status</th>
              <th scope="col" className="px-4 py-3 font-medium">Categories</th>
              <th scope="col" className="px-4 py-3 text-right font-medium">Variants</th>
              <th scope="col" className="px-4 py-3 text-right font-medium">Price From</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {products.map((product) => {
              const prices = product.variants.map((variant) => variant.price);
              const priceFrom = prices.length === 0 ? null : Math.min(...prices);
              return (
                <tr key={product.id}>
                  <td className="px-4 py-3 font-medium text-foreground">
                    <Link
                      href={`/admin/products/${product.id}`}
                      className="underline-offset-4 hover:underline"
                    >
                      {product.name}
                    </Link>
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-muted-foreground">
                    {product.slug}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${
                        product.status === "published"
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-muted text-muted-foreground"
                      }`}
                    >
                      {product.status === "published" ? "Published" : "Draft"}
                    </span>
                    {product.is_disabled && (
                      <span className="ml-2 text-xs text-destructive">Disabled</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">
                    {product.categories.length === 0
                      ? "None"
                      : product.categories.map((entry) => entry.category.name).join(", ")}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {product.variants.length}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums text-foreground">
                    {priceFrom === null ? "—" : formatPrice(priceFrom)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
