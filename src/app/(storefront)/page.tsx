import Link from "next/link";
import type { Metadata } from "next";

import { ProductCard } from "@/components/storefront/product-card";
import { listCategories } from "@/modules/catalog/services/category-service";
import { listStorefrontProducts } from "@/modules/catalog/services/storefront-service";
import { getHomepageForStorefront } from "@/modules/content/services/homepage-service";

export const metadata: Metadata = {
  alternates: { canonical: "/" },
};

// DB-backed storefront pages render per request: V1 has no caching layer
// (DEC-013), and static prerendering would freeze catalog data at build time.
export const dynamic = "force-dynamic";

const LATEST_PRODUCTS = 8;

/**
 * Storefront home page (Phase B / B2, DEC-047). Server Component: reads catalog
 * and content data directly through module services (DEC-030 pattern — no HTTP
 * calls to the application's own Route Handlers). Empty states are explicit;
 * data failures are deliberately not caught so genuine errors surface.
 */
export default async function HomePage() {
  const [{ hero, featuredCollections }, latest, categories] = await Promise.all([
    getHomepageForStorefront(),
    listStorefrontProducts({ pageSize: LATEST_PRODUCTS }),
    listCategories(),
  ]);
  const topLevel = categories.filter((category) => category.parent_id === null);

  return (
    <div className="mx-auto w-full max-w-6xl space-y-12 px-4 py-10 sm:px-6">
      <section aria-labelledby="intro-heading" className="space-y-2">
        <h1
          id="intro-heading"
          className="text-3xl font-semibold tracking-tight"
        >
          {hero.heading}
        </h1>
        {hero.subheading && (
          <p className="max-w-2xl leading-7 text-muted-foreground">
            {hero.subheading}
          </p>
        )}
        {hero.ctaLabel && hero.ctaHref && (
          <div className="pt-2">
            <Link
              href={hero.ctaHref}
              className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground shadow-xs transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {hero.ctaLabel}
            </Link>
          </div>
        )}
      </section>

      {featuredCollections.map((collection) => (
        <section
          key={collection.id}
          aria-labelledby={`collection-heading-${collection.id}`}
          className="space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2
              id={`collection-heading-${collection.id}`}
              className="text-xl font-semibold"
            >
              <Link
                href={`/collections/${collection.slug}`}
                className="hover:underline"
              >
                {collection.name}
              </Link>
            </h2>
            <Link
              href={`/collections/${collection.slug}`}
              className="text-sm font-medium text-muted-foreground hover:text-foreground"
            >
              View all &rarr;
            </Link>
          </div>
          <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {collection.products.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </ul>
        </section>
      ))}

      <section aria-labelledby="categories-heading" className="space-y-4">
        <h2 id="categories-heading" className="text-xl font-semibold">
          Shop by category
        </h2>
        {topLevel.length === 0 ? (
          <p className="text-muted-foreground">No categories yet.</p>
        ) : (
          <ul className="flex flex-wrap gap-3">
            {topLevel.map((category) => (
              <li key={category.id}>
                <Link
                  href={`/categories/${category.slug}`}
                  className="rounded-full border px-4 py-2 text-sm transition-colors hover:bg-muted"
                >
                  {category.name}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="latest-heading" className="space-y-4">
        <h2 id="latest-heading" className="text-xl font-semibold">
          Latest products
        </h2>
        {latest.items.length === 0 ? (
          <p className="text-muted-foreground">No products to show yet.</p>
        ) : (
          <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {latest.items.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
