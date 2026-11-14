import { ArrowRight, PackageSearch, ShieldCheck, Truck } from "lucide-react";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";

import { ProductCard } from "@/components/storefront/product-card";
import { buttonVariants } from "@/components/ui/button";
import { siteConfig } from "@/lib/config/site";
import { cn, formatPrice } from "@/lib/utils";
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

const SECTION_HEADING_CLASS = "text-2xl font-semibold tracking-tight";
const VIEW_ALL_CLASS =
  "text-sm font-medium text-muted-foreground hover:text-foreground";
const PRODUCT_GRID_CLASS =
  "grid grid-cols-2 gap-x-4 gap-y-8 md:grid-cols-4";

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
    <div className="mx-auto w-full max-w-6xl space-y-14 px-4 py-8 sm:space-y-16 sm:px-6">
      {hero.heroImage ? (
        <section
          aria-labelledby="intro-heading"
          className="relative isolate flex min-h-[22rem] items-center overflow-hidden rounded-3xl sm:min-h-[28rem]"
        >
          <Image
            src={hero.heroImage.url}
            alt=""
            fill
            priority
            sizes="(min-width: 1280px) 1152px, 100vw"
            className="object-cover"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-r from-black/70 via-black/45 to-black/10"
          />
          <div className="relative z-10 px-6 py-14 sm:px-12">
            <h1
              id="intro-heading"
              className="max-w-3xl text-4xl font-semibold tracking-tight text-white sm:text-6xl"
            >
              {hero.heading}
            </h1>
            {hero.subheading && (
              <p className="mt-4 max-w-xl text-lg text-white/85">
                {hero.subheading}
              </p>
            )}
            {hero.ctaLabel && hero.ctaHref && (
              <Link
                href={hero.ctaHref}
                className={cn(
                  buttonVariants({ variant: "secondary", size: "lg" }),
                  "mt-8",
                )}
              >
                {hero.ctaLabel}
              </Link>
            )}
          </div>
        </section>
      ) : (
        <section
          aria-labelledby="intro-heading"
          className="relative overflow-hidden rounded-3xl bg-primary px-6 py-14 text-primary-foreground sm:px-12 sm:py-20"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none hidden sm:block"
          >
            <div className="absolute -top-16 -right-16 size-72 rounded-full bg-primary-foreground/10" />
            <div className="absolute right-24 -bottom-20 size-48 rounded-full bg-primary-foreground/10" />
          </div>
          <div className="relative">
            <h1
              id="intro-heading"
              className="max-w-3xl text-4xl font-semibold tracking-tight sm:text-6xl"
            >
              {hero.heading}
            </h1>
            {hero.subheading && (
              <p className="mt-4 max-w-xl text-lg text-primary-foreground/80">
                {hero.subheading}
              </p>
            )}
            {hero.ctaLabel && hero.ctaHref && (
              <Link
                href={hero.ctaHref}
                className={cn(
                  buttonVariants({ variant: "secondary", size: "lg" }),
                  "mt-8",
                )}
              >
                {hero.ctaLabel}
              </Link>
            )}
          </div>
        </section>
      )}

      <ul className="grid gap-4 sm:grid-cols-3">
        <li className="flex items-start gap-3">
          <span className="rounded-full bg-muted p-2.5">
            <Truck aria-hidden="true" className="size-5" />
          </span>
          <span>
            <span className="block text-sm font-semibold">
              Flat-rate shipping
            </span>
            <span className="block text-sm text-muted-foreground">
              {formatPrice(siteConfig.shipping.flatRateMinorUnits)} on every
              order.
            </span>
          </span>
        </li>
        <li className="flex items-start gap-3">
          <span className="rounded-full bg-muted p-2.5">
            <ShieldCheck aria-hidden="true" className="size-5" />
          </span>
          <span>
            <span className="block text-sm font-semibold">Secure checkout</span>
            <span className="block text-sm text-muted-foreground">
              Payments are processed securely by Stripe.
            </span>
          </span>
        </li>
        <li className="flex items-start gap-3">
          <span className="rounded-full bg-muted p-2.5">
            <PackageSearch aria-hidden="true" className="size-5" />
          </span>
          <span>
            <span className="block text-sm font-semibold">
              Track your order
            </span>
            <span className="block text-sm text-muted-foreground">
              Look up any order with your email.
            </span>
          </span>
        </li>
      </ul>

      {featuredCollections.map((collection) => (
        <section
          key={collection.id}
          aria-labelledby={`collection-heading-${collection.id}`}
          className="space-y-4"
        >
          <div className="flex items-end justify-between">
            <h2
              id={`collection-heading-${collection.id}`}
              className={SECTION_HEADING_CLASS}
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
              className={VIEW_ALL_CLASS}
            >
              View all &rarr;
            </Link>
          </div>
          <ul className={PRODUCT_GRID_CLASS}>
            {collection.products.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </ul>
        </section>
      ))}

      <section aria-labelledby="categories-heading" className="space-y-4">
        <div className="flex items-end justify-between">
          <h2 id="categories-heading" className={SECTION_HEADING_CLASS}>
            Shop by category
          </h2>
        </div>
        {topLevel.length === 0 ? (
          <p className="text-muted-foreground">No categories yet.</p>
        ) : (
          <ul className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {topLevel.map((category) => (
              <li key={category.id}>
                <Link
                  href={`/categories/${category.slug}`}
                  className="group flex min-h-28 flex-col justify-between rounded-2xl border bg-secondary p-5 transition-colors hover:bg-accent"
                >
                  <span className="text-lg font-semibold">
                    {category.name}
                  </span>
                  <span className="flex items-center gap-1 text-sm font-medium">
                    Shop now
                    <ArrowRight
                      aria-hidden="true"
                      className="size-4 transition-transform group-hover:translate-x-1"
                    />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="latest-heading" className="space-y-4">
        <div className="flex items-end justify-between">
          <h2 id="latest-heading" className={SECTION_HEADING_CLASS}>
            Latest products
          </h2>
        </div>
        {latest.items.length === 0 ? (
          <p className="text-muted-foreground">No products to show yet.</p>
        ) : (
          <ul className={PRODUCT_GRID_CLASS}>
            {latest.items.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
