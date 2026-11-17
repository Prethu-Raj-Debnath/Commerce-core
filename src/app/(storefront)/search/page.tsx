import type { Metadata } from "next";
import Link from "next/link";

import {
  PaginationNav,
  pageHref,
  resolvePageParam,
  type SearchParams,
} from "@/components/storefront/pagination";
import { ProductCard } from "@/components/storefront/product-card";
import { SearchForm } from "@/components/storefront/search-form";
import { storefrontListQuerySchema } from "@/modules/catalog/validation";
import { listStorefrontProducts } from "@/modules/catalog/services/storefront-service";

// DB-backed storefront pages render per request (see the home page).
export const dynamic = "force-dynamic";

const BASE_PATH = "/search";

type SearchPageProps = {
  searchParams: Promise<SearchParams>;
};

/**
 * Validated query text. Blank, whitespace-only, or malformed query values all
 * mean "no query" — never an error and never a restrictive empty search.
 */
function resolveQuery(searchParams: SearchParams): string | undefined {
  const parsed = storefrontListQuerySchema
    .pick({ q: true })
    .safeParse({ q: searchParams.q });
  const q = parsed.success ? parsed.data.q : undefined;
  return q ? q : undefined;
}

export async function generateMetadata({
  searchParams,
}: SearchPageProps): Promise<Metadata> {
  const q = resolveQuery(await searchParams);

  return {
    title: q ? `Search — ${q}` : "Search",
    description: "Search the product catalog.",
    alternates: { canonical: BASE_PATH },
    // Search URLs are arbitrary query permutations — never indexed (no
    // existing SEO convention endorses indexing query results; DEC-004's
    // canonical handling applies to indexable pages).
    robots: { index: false, follow: true },
  };
}

/**
 * Search page (Phase B). Server Component over B1's `listStorefrontProducts`
 * `q` dimension (DEC-011: name + description only) — no separate search
 * service, no public read API. Pagination preserves the validated query via
 * the shared pagination module.
 */
export default async function SearchPage({ searchParams }: SearchPageProps) {
  const params = await searchParams;
  const q = resolveQuery(params);
  const page = resolvePageParam(params);
  const data = q !== undefined ? await listStorefrontProducts({ q, page }) : null;

  return (
    <div className="mx-auto w-full max-w-6xl space-y-8 px-4 py-10 sm:px-6">
      <div className="space-y-4">
        <h1 className="text-3xl font-semibold tracking-tight">Search</h1>
        <div className="max-w-xl">
          <SearchForm defaultValue={q} />
        </div>
      </div>

      {q === undefined ? (
        <p className="text-muted-foreground">
          Enter a search term to find products.
        </p>
      ) : data && data.items.length === 0 ? (
        <p className="text-muted-foreground">
          {data.total === 0 ? (
            <>No products found for &ldquo;{q}&rdquo;.</>
          ) : (
            <>
              No products on this page.{" "}
              <Link
                href={pageHref(BASE_PATH, 1, { q })}
                className="underline hover:text-foreground"
              >
                Back to the first page
              </Link>
              .
            </>
          )}
        </p>
      ) : data ? (
        <>
          <p className="text-muted-foreground">
            {data.total} {data.total === 1 ? "result" : "results"} for
            &ldquo;{q}&rdquo;
          </p>
          <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {data.items.map((product) => (
              <ProductCard
                key={product.id}
                product={product}
                headingLevel="h2"
              />
            ))}
          </ul>
        </>
      ) : null}

      {data && (
        <PaginationNav
          basePath={BASE_PATH}
          page={data.page}
          totalPages={data.totalPages}
          params={q ? { q } : undefined}
        />
      )}
    </div>
  );
}
