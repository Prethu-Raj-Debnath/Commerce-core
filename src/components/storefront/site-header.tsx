import Link from "next/link";

import { AccountNav } from "./account-nav";
import { SearchForm } from "@/components/storefront/search-form";
import { siteConfig } from "@/lib/config/site";
import { listCategories } from "@/modules/catalog/services/category-service";
import { listPublishedCollections } from "@/modules/catalog/services/collection-service";

/**
 * Shared storefront header with category navigation backed by real category
 * data (`category-service.listCategories()` — the module's existing read, in
 * its established name order). Top-level categories (no parent) are shown;
 * the full tree lands with category browsing. Categories have no visibility
 * flags in the schema, so all of them are public. An empty catalog simply
 * renders the brand — data failures are deliberately NOT caught here so real
 * errors surface instead of a quietly degraded nav.
 */
export async function SiteHeader() {
  const [categories, publishedCollections] = await Promise.all([
    listCategories(),
    listPublishedCollections(),
  ]);
  const topLevel = categories.filter((category) => category.parent_id === null);
  const hasCollections = publishedCollections.length > 0;

  return (
    <header className="border-b bg-background">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:text-sm focus:shadow-md"
      >
        Skip to content
      </a>
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-3 px-4 py-4 sm:px-6 md:flex-row md:items-center md:justify-between">
        <Link href="/" className="text-lg font-semibold tracking-tight">
          {siteConfig.name}
        </Link>
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:gap-6">
          {(topLevel.length > 0 || hasCollections) && (
            <nav aria-label="Storefront navigation">
              <ul className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
                {topLevel.map((category) => (
                  <li key={category.id}>
                    <Link
                      href={`/categories/${category.slug}`}
                      className="text-muted-foreground transition-colors hover:text-foreground"
                    >
                      {category.name}
                    </Link>
                  </li>
                ))}
                {hasCollections && (
                  <li>
                    <Link
                      href="/collections"
                      className="text-muted-foreground transition-colors hover:text-foreground"
                    >
                      Collections
                    </Link>
                  </li>
                )}
              </ul>
            </nav>
          )}
          <div className="w-full md:w-56">
            <SearchForm />
          </div>
          <Link
            href="/cart"
            className="text-sm text-muted-foreground transition-colors hover:text-foreground"
          >
            Cart
          </Link>
          {await AccountNav()}
        </div>
      </div>
    </header>
  );
}
