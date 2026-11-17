import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";

import {
  FilterForm,
  filterLinkParams,
  hasActiveFilters,
  resolveFilters,
  type FilterValues,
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

type CategoryPageProps = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<SearchParams>;
};

/**
 * Shared between `generateMetadata` and the page so both see the same
 * category (one query per request) and both 404 identically. Slugs are unique
 * (schema), so an unknown slug is a genuine 404.
 */
const loadCategory = cache(async (slug: string) => {
  const categories = await listCategories();
  const category = categories.find((row) => row.slug === slug);
  if (!category) {
    notFound();
  }
  return category;
});

/**
 * Primitive arguments on purpose: React `cache` dedupes by argument identity,
 * so object arguments would silently miss.
 */
const loadProducts = cache(
  async (
    categorySlug: string,
    page: number,
    minPrice?: number,
    maxPrice?: number,
    inStock?: "true" | "false",
    sort?: StorefrontSort,
    q?: string,
  ) =>
    listStorefrontProducts({
      categorySlug,
      page,
      minPrice,
      maxPrice,
      inStock,
      sort,
      q,
    }),
);

function serviceArgs(service: ServiceFilters) {
  return [
    service.minPrice,
    service.maxPrice,
    service.inStock,
    service.sort,
    service.q,
  ] as const;
}

function categoryPath(slug: string): string {
  return `/categories/${slug}`;
}

/**
 * The category lives in the URL path and is authoritative: a `categorySlug`
 * query parameter is ignored here, and only the non-category filter
 * dimensions are echoed into form values and links — so applying other
 * filters can never discard the current category.
 */
function pageFilters(
  filters: ReturnType<typeof resolveFilters>,
): { values: FilterValues; service: ServiceFilters } {
  return {
    values: {
      minPrice: filters.values.minPrice,
      maxPrice: filters.values.maxPrice,
      inStock: filters.values.inStock,
      sort: filters.values.sort,
      q: filters.values.q,
    },
    service: {
      minPrice: filters.service.minPrice,
      maxPrice: filters.service.maxPrice,
      inStock: filters.service.inStock,
      sort: filters.service.sort,
      q: filters.service.q,
    },
  };
}

export async function generateMetadata({
  params,
  searchParams,
}: CategoryPageProps): Promise<Metadata> {
  const category = await loadCategory((await params).slug);
  const search = await searchParams;
  const { values, service } = pageFilters(resolveFilters(search));

  // Filtered URLs are arbitrary parameter combinations — never index them
  // (same policy as /search); the clean category URL is canonical (DEC-004).
  if (hasActiveFilters(values)) {
    return {
      title: category.name,
      description: `Browse products in ${category.name}.`,
      alternates: { canonical: pageHref(categoryPath(category.slug), 1) },
      robots: { index: false, follow: true },
    };
  }

  const page = resolvePageParam(search);
  const data = await loadProducts(
    category.slug,
    page,
    ...serviceArgs(service),
  );
  // Out-of-range pages render an empty shell — canonicalize the category's
  // first page instead (DEC-004).
  const canonicalPage = page > Math.max(data.totalPages, 1) ? 1 : page;

  return {
    title:
      canonicalPage > 1
        ? `${category.name} — Page ${canonicalPage}`
        : category.name,
    description: `Browse products in ${category.name}.`,
    alternates: {
      canonical: pageHref(categoryPath(category.slug), canonicalPage),
    },
  };
}

/**
 * Category detail (Phase B). Products come from `listStorefrontProducts` with
 * its `categorySlug` filter, whose descendant-inclusion semantics are B1's —
 * not reimplemented. Filters come from the shared filter module; pagination
 * from the shared pagination module.
 */
export default async function CategoryPage({
  params,
  searchParams,
}: CategoryPageProps) {
  const category = await loadCategory((await params).slug);
  const search = await searchParams;
  const page = resolvePageParam(search);
  const filters = resolveFilters(search);
  const { values, service } = pageFilters(filters);
  const data = await loadProducts(
    category.slug,
    page,
    ...serviceArgs(service),
  );

  const basePath = categoryPath(category.slug);
  const filtered = hasActiveFilters(values);
  const linkParams = filterLinkParams(values);

  return (
    <div className="mx-auto w-full max-w-6xl space-y-8 px-4 py-10 sm:px-6">
      <div className="space-y-1">
        <h1 className="text-3xl font-semibold tracking-tight">
          {category.name}
        </h1>
        {data.total > 0 && (
          <p className="text-muted-foreground">
            {data.total} {data.total === 1 ? "product" : "products"}
          </p>
        )}
      </div>

      <FilterForm action={basePath} values={values} />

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
                href={pageHref(basePath, 1, linkParams)}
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
        basePath={basePath}
        page={data.page}
        totalPages={data.totalPages}
        params={linkParams}
      />
    </div>
  );
}
