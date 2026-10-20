import Link from "next/link";

import { storefrontListQuerySchema } from "@/modules/catalog/validation";

/**
 * Shared storefront pagination: one place defines how `?page` is validated
 * (invalid values degrade to page 1 — never an error), how page links are
 * shaped (page 1 is the clean canonical path without a parameter), and how the
 * controls render. Used by every paginated storefront page so their behavior
 * cannot drift apart.
 */

export type SearchParams = Record<string, string | string[] | undefined>;

export function resolvePageParam(searchParams: SearchParams): number {
  const parsed = storefrontListQuerySchema
    .pick({ page: true })
    .safeParse({ page: searchParams.page });
  return parsed.success ? parsed.data.page : 1;
}

export function pageHref(
  basePath: string,
  page: number,
  params?: Record<string, string>,
): string {
  const search = new URLSearchParams(params);
  if (page > 1) {
    search.set("page", String(page));
  }
  const queryString = search.toString();
  return queryString ? `${basePath}?${queryString}` : basePath;
}

/**
 * Previous / "Page X of Y" / Next controls. Renders nothing for single-page
 * results — and also nothing when the requested page is out of range, so a
 * misleading "Page 99 of 2" is never shown (the page itself offers the way
 * back).
 */
export function PaginationNav({
  basePath,
  page,
  totalPages,
  params,
}: {
  basePath: string;
  page: number;
  totalPages: number;
  /** Validated parameters to preserve through the links (e.g. a search query). */
  params?: Record<string, string>;
}) {
  if (totalPages <= 1 || page > totalPages) {
    return null;
  }

  return (
    <nav
      aria-label="Pagination"
      className="flex items-center justify-between text-sm"
    >
      {page > 1 ? (
        <Link
          href={pageHref(basePath, page - 1, params)}
          className="text-muted-foreground hover:text-foreground"
          rel="prev"
        >
          Previous
        </Link>
      ) : (
        <span aria-hidden="true">Previous</span>
      )}
      <p className="text-muted-foreground">
        Page {page} of {totalPages}
      </p>
      {page < totalPages ? (
        <Link
          href={pageHref(basePath, page + 1, params)}
          className="text-muted-foreground hover:text-foreground"
          rel="next"
        >
          Next
        </Link>
      ) : (
        <span aria-hidden="true">Next</span>
      )}
    </nav>
  );
}
