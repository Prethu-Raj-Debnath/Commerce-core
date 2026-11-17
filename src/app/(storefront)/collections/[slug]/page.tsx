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
import { NotFoundError } from "@/lib/api/errors";
import * as collectionService from "@/modules/catalog/services/collection-service";
import {
  listStorefrontProducts,
  type StorefrontSort,
} from "@/modules/catalog/services/storefront-service";

export const dynamic = "force-dynamic";

type CollectionPageProps = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<SearchParams>;
};

/**
 * Shared between `generateMetadata` and the page so both see the same
 * collection (one query per request) and both 404 identically for unknown or unpublished slugs.
 */
const loadCollection = cache(async (slug: string) => {
  try {
    return await collectionService.getPublishedCollectionBySlug(slug);
  } catch (error) {
    if (error instanceof NotFoundError) {
      notFound();
    }
    throw error;
  }
});

const loadProducts = cache(
  async (
    collectionSlug: string,
    page: number,
    minPrice?: number,
    maxPrice?: number,
    inStock?: "true" | "false",
    sort?: StorefrontSort,
    q?: string,
  ) =>
    listStorefrontProducts({
      collectionSlug,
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

function collectionPath(slug: string): string {
  return `/collections/${slug}`;
}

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
}: CollectionPageProps): Promise<Metadata> {
  const collection = await loadCollection((await params).slug);
  const search = await searchParams;
  const { values, service } = pageFilters(resolveFilters(search));
  const basePath = collectionPath(collection.slug);

  // Filtered or sorted URLs get noindex, canonical to clean base path (DEC-004, DEC-043, DEC-045)
  if (hasActiveFilters(values)) {
    return {
      title: collection.name,
      description:
        collection.description ?? `Browse products in ${collection.name}.`,
      alternates: { canonical: pageHref(basePath, 1) },
      robots: { index: false, follow: true },
    };
  }

  const page = resolvePageParam(search);
  const data = await loadProducts(
    collection.slug,
    page,
    ...serviceArgs(service),
  );

  // A published collection with zero visible products is noindex (DEC-046)
  if (data.total === 0) {
    return {
      title: collection.name,
      description:
        collection.description ?? `Browse products in ${collection.name}.`,
      alternates: { canonical: pageHref(basePath, 1) },
      robots: { index: false, follow: false },
    };
  }

  const canonicalPage = page > Math.max(data.totalPages, 1) ? 1 : page;

  return {
    title:
      canonicalPage > 1
        ? `${collection.name} — Page ${canonicalPage}`
        : collection.name,
    description:
      collection.description ?? `Browse products in ${collection.name}.`,
    alternates: {
      canonical: pageHref(basePath, canonicalPage),
    },
  };
}

export default async function CollectionPage({
  params,
  searchParams,
}: CollectionPageProps) {
  const collection = await loadCollection((await params).slug);
  const search = await searchParams;
  const page = resolvePageParam(search);
  const filters = resolveFilters(search);
  const { values, service } = pageFilters(filters);
  const data = await loadProducts(
    collection.slug,
    page,
    ...serviceArgs(service),
  );

  const basePath = collectionPath(collection.slug);
  const filtered = hasActiveFilters(values);
  const linkParams = filterLinkParams(values);

  return (
    <div className="mx-auto w-full max-w-6xl space-y-8 px-4 py-10 sm:px-6">
      <div className="space-y-1">
        <h1 className="text-3xl font-semibold tracking-tight">
          {collection.name}
        </h1>
        {collection.description && (
          <p className="text-muted-foreground">{collection.description}</p>
        )}
        {data.total > 0 && (
          <p className="text-sm text-muted-foreground">
            {data.total} {data.total === 1 ? "product" : "products"}
          </p>
        )}
      </div>

      <FilterForm action={basePath} values={values} showFeatured={true} />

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
