import type { Metadata } from "next";
import Link from "next/link";
import { cache } from "react";

import {
  FilterForm,
  filterLinkParams,
  hasActiveFilters,
  resolveFilters,
  type ServiceFilters,
} from "@/components/storefront/filters";
import {
  PaginationNav,
  pageHref,
  resolvePageParam,
  type SearchParams,
} from "@/components/storefront/pagination";
import { ProductCard } from "@/components/storefront/product-card";
import { listCategories } from "@/modules/catalog/services/category-service";
import {
  listStorefrontProducts,
  type StorefrontSort,
} from "@/modules/catalog/services/storefront-service";

// DB-backed storefront pages render per request (see the home page).
export const dynamic = "force-dynamic";

const BASE_PATH = "/products";

type ProductsPageProps = {
  searchParams: Promise<SearchParams>;
};

/**
 * Shared between `generateMetadata` and the page so metadata and content agree
 * (one query per request). Arguments are primitives on purpose: React `cache`
 * dedupes by argument identity, so object arguments would silently miss.
 */
const loadProducts = cache(
  async (
    page: number,
    categorySlug?: string,
    minPrice?: number,
    maxPrice?: number,
    inStock?: "true" | "false",
    sort?: StorefrontSort,
    q?: string,
  ) =>
    listStorefrontProducts({
      page,
      categorySlug,
      minPrice,
      maxPrice,
      inStock,
      sort,
      q,
    }),
);

function serviceArgs(service: ServiceFilters) {
  return [
    service.categorySlug,
    service.minPrice,
    service.maxPrice,
    service.inStock,
    service.sort,
    service.q,
  ] as const;
}

export async function generateMetadata({
  searchParams,
}: ProductsPageProps): Promise<Metadata> {
  const params = await searchParams;
  const page = resolvePageParam(params);
  const filters = resolveFilters(params);

  // Filtered URLs are arbitrary parameter combinations — never index them
  // (same policy as /search). Canonical target (DEC-004): when the *only*
  // active filter is a valid category, this page renders exactly the category
  // page's listing (same service filter, ordering, and pagination), so the
  // category URL is the semantically equivalent canonical home. Any other
  // filter combination, or an unknown/invalid category slug, points at the
  // clean listing URL — never at an unrelated category.
  if (hasActiveFilters(filters.values)) {
    const data = await loadProducts(page, ...serviceArgs(filters.service));
    const canonicalPage = page > Math.max(data.totalPages, 1) ? 1 : page;
    let canonical = pageHref(BASE_PATH, 1);

    const categorySlug = filters.values.categorySlug;
    const onlyCategory =
      categorySlug !== undefined &&
      filters.values.minPrice === undefined &&
      filters.values.maxPrice === undefined &&
      filters.values.inStock === undefined &&
      filters.values.sort === undefined &&
      filters.values.q === undefined;
    if (onlyCategory) {
      const categories = await listCategories();
      if (categories.some((category) => category.slug === categorySlug)) {
        canonical = pageHref(`/categories/${categorySlug}`, canonicalPage);
      }
    }

    return {
      title: "Products",
      description: "Browse the full product catalog.",
      alternates: { canonical },
      robots: { index: false, follow: true },
    };
  }

  const data = await loadProducts(page, ...serviceArgs(filters.service));
  // Out-of-range pages render an empty shell — point crawlers at the first
  // page instead of canonicalizing an empty variant (DEC-004).
  const canonicalPage = page > Math.max(data.totalPages, 1) ? 1 : page;

  return {
    title: canonicalPage > 1 ? `Products — Page ${canonicalPage}` : "Products",
    description: "Browse the full product catalog.",
    alternates: { canonical: pageHref(BASE_PATH, canonicalPage) },
  };
}

export default async function ProductsPage({
  searchParams,
}: ProductsPageProps) {
  const params = await searchParams;
  const page = resolvePageParam(params);
  const filters = resolveFilters(params);
  const [data, categories] = await Promise.all([
    loadProducts(page, ...serviceArgs(filters.service)),
    listCategories(),
  ]);

  const filtered = hasActiveFilters(filters.values);
  const linkParams = filterLinkParams(filters.values);

  return (
    <div className="mx-auto w-full max-w-6xl space-y-8 px-4 py-10 sm:px-6">
      <div className="space-y-1">
        <h1 className="text-3xl font-semibold tracking-tight">Products</h1>
        {data.total > 0 && (
          <p className="text-muted-foreground">
            {data.total} {data.total === 1 ? "product" : "products"}
          </p>
        )}
      </div>

      <FilterForm
        action={BASE_PATH}
        values={filters.values}
        categories={categories}
      />

      {filters.ignored && (
        <p className="text-sm text-muted-foreground">
          Some filter values in the link were invalid and were ignored.
        </p>
      )}

      {data.items.length === 0 ? (
        <p className="text-muted-foreground">
          {filters.contradictoryRange ? (
            "Your minimum price is above your maximum price, so no products can match."
          ) : data.total === 0 ? (
            filtered ? (
              "No products match your filters."
            ) : (
              "No products to show yet."
            )
          ) : (
            <>
              No products on this page.{" "}
              <Link
                href={pageHref(BASE_PATH, 1, linkParams)}
                className="underline hover:text-foreground"
              >
                Back to the first page
              </Link>
              .
            </>
          )}
        </p>
      ) : (
        <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          {data.items.map((product) => (
            <ProductCard
              key={product.id}
              product={product}
              headingLevel="h2"
            />
          ))}
        </ul>
      )}

      <PaginationNav
        basePath={BASE_PATH}
        page={data.page}
        totalPages={data.totalPages}
        params={linkParams}
      />
    </div>
  );
}
