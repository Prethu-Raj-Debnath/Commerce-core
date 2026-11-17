import type { Metadata } from "next";
import Link from "next/link";

import { AdminForbidden } from "@/components/admin/admin-forbidden";
import { PageHeader } from "@/components/admin/page-header";
import { ProductThumb } from "@/components/admin/product-thumb";
import { StatusBadge } from "@/components/admin/status-badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { authorizeAdminPage } from "@/lib/auth/server";
import { formatPrice } from "@/lib/utils";
import * as productService from "@/modules/catalog/services/product-service";

export const metadata: Metadata = {
  title: "Products | Commerce-Core Admin",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

type ProductStatus = "draft" | "published";

type ProductsPageProps = {
  searchParams: Promise<{ q?: string | string[]; status?: string | string[] }>;
};

function firstValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function filterHref(
  status: ProductStatus | undefined,
  q: string | undefined,
): string {
  const params = new URLSearchParams();
  if (status) {
    params.set("status", status);
  }
  if (q) {
    params.set("q", q);
  }
  const query = params.toString();
  return query ? `/admin/products?${query}` : "/admin/products";
}

function priceFrom(product: { variants: { price: number }[] }): number | null {
  if (product.variants.length === 0) {
    return null;
  }
  return Math.min(...product.variants.map((variant) => variant.price));
}

function categoryNames(product: {
  categories: { category: { name: string } }[];
}): string {
  return product.categories.length === 0
    ? "None"
    : product.categories.map((entry) => entry.category.name).join(", ");
}

export default async function AdminProductsPage({
  searchParams,
}: ProductsPageProps) {
  const auth = await authorizeAdminPage("/admin/products");
  if (!auth.authorized) return <AdminForbidden />;

  const params = await searchParams;
  const trimmedQuery = firstValue(params.q)?.trim().slice(0, 100);
  const q = trimmedQuery ? trimmedQuery : undefined;
  const rawStatus = firstValue(params.status);
  const status: ProductStatus | undefined =
    rawStatus === "draft" || rawStatus === "published" ? rawStatus : undefined;

  const products = await productService.listProducts(status, q);
  const hasFilters = q !== undefined || status !== undefined;

  return (
    <div className="space-y-8">
      <PageHeader
        title="Products"
        description="Create and maintain your catalog products."
        actions={
          <Link href="/admin/products/new" className={buttonVariants()}>
            New Product
          </Link>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <form
            method="get"
            action="/admin/products"
            role="search"
            className="flex w-full flex-nowrap items-center gap-2 sm:w-auto"
          >
            {status && <input type="hidden" name="status" value={status} />}
            <Input
              type="search"
              name="q"
              defaultValue={q}
              placeholder="Search products by name"
              aria-label="Search products"
              className="min-w-0 flex-1 sm:w-72 sm:flex-none"
            />
            <Button type="submit" variant="outline">
              Search
            </Button>

            {hasFilters && (
              <Link
                href="/admin/products"
                className="text-sm text-muted-foreground hover:text-foreground"
              >
                Clear
              </Link>
            )}
          </form>

          <nav aria-label="Filter products by status">
            <ul className="flex flex-wrap gap-2 text-sm">
              <li>
                <Link
                  href={filterHref(undefined, q)}
                  aria-current={status === undefined ? "page" : undefined}
                  className={`inline-flex items-center rounded-full px-3 py-1 font-medium ${
                    status === undefined
                      ? "bg-primary text-primary-foreground"
                      : "border bg-card text-muted-foreground hover:text-foreground"
                  }`}
                >
                  All
                </Link>
              </li>
              <li>
                <Link
                  href={filterHref("published", q)}
                  aria-current={status === "published" ? "page" : undefined}
                  className={`inline-flex items-center rounded-full px-3 py-1 font-medium ${
                    status === "published"
                      ? "bg-primary text-primary-foreground"
                      : "border bg-card text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Published
                </Link>
              </li>
              <li>
                <Link
                  href={filterHref("draft", q)}
                  aria-current={status === "draft" ? "page" : undefined}
                  className={`inline-flex items-center rounded-full px-3 py-1 font-medium ${
                    status === "draft"
                      ? "bg-primary text-primary-foreground"
                      : "border bg-card text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Draft
                </Link>
              </li>
            </ul>
          </nav>
        </div>

        <p className="text-sm text-muted-foreground">
          {products.length} {products.length === 1 ? "product" : "products"}
        </p>
      </div>

      {products.length === 0 ? (
        hasFilters ? (
          <div className="rounded-lg border bg-card p-6 text-sm text-muted-foreground">
            <p>No products match your filters.</p>
            <Link
              href="/admin/products"
              className="mt-3 inline-block text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
            >
              Clear
            </Link>
          </div>
        ) : (
          <div className="rounded-lg border bg-card p-6 text-sm text-muted-foreground">
            <p>No products yet.</p>
            <Link
              href="/admin/products/new"
              className={buttonVariants({ className: "mt-3" })}
            >
              Create your first product
            </Link>
          </div>
        )
      ) : (
        <>
          <div className="hidden overflow-x-auto rounded-lg border bg-card shadow-sm md:block">
            <table className="w-full text-left text-sm">
              <thead className="border-b bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th scope="col" className="px-4 py-3 font-medium">
                    Product
                  </th>
                  <th scope="col" className="px-4 py-3 font-medium">
                    Status
                  </th>
                  <th scope="col" className="px-4 py-3 font-medium">
                    Categories
                  </th>
                  <th scope="col" className="px-4 py-3 text-right font-medium">
                    Variants
                  </th>
                  <th scope="col" className="px-4 py-3 text-right font-medium">
                    Price from
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {products.map((product) => {
                  const price = priceFrom(product);

                  return (
                    <tr key={product.id}>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <ProductThumb image={product.images[0]} />
                          <div className="min-w-0">
                            <Link
                              href={`/admin/products/${product.id}`}
                              className="font-medium text-foreground underline-offset-4 hover:underline"
                            >
                              {product.name}
                            </Link>
                            <p className="font-mono text-xs text-muted-foreground">
                              {product.slug}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <StatusBadge
                            tone={
                              product.status === "published"
                                ? "success"
                                : "neutral"
                            }
                          >
                            {product.status === "published"
                              ? "Published"
                              : "Draft"}
                          </StatusBadge>
                          {product.is_disabled && (
                            <StatusBadge tone="danger">Disabled</StatusBadge>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">
                        <span className="block max-w-[14rem] truncate">
                          {categoryNames(product)}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {product.variants.length}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-foreground">
                        {price === null ? "—" : formatPrice(price)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <ul className="divide-y rounded-lg border bg-card shadow-sm md:hidden">
            {products.map((product) => {
              const price = priceFrom(product);

              return (
                <li key={product.id}>
                  <Link
                    href={`/admin/products/${product.id}`}
                    className="flex items-center gap-3 p-3 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                  >
                    <ProductThumb image={product.images[0]} />
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-foreground line-clamp-2">
                        {product.name}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {categoryNames(product)}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-2">
                        <StatusBadge
                          tone={
                            product.status === "published"
                              ? "success"
                              : "neutral"
                          }
                        >
                          {product.status === "published"
                            ? "Published"
                            : "Draft"}
                        </StatusBadge>
                        {product.is_disabled && (
                          <StatusBadge tone="danger">Disabled</StatusBadge>
                        )}
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="font-medium tabular-nums text-foreground">
                        {price === null ? "—" : formatPrice(price)}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {product.variants.length}{" "}
                        {product.variants.length === 1 ? "variant" : "variants"}
                      </p>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
