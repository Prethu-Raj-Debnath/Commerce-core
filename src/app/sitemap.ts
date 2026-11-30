import type { MetadataRoute } from "next";

import { siteConfig } from "@/lib/config/site";
import { listCategories } from "@/modules/catalog/services/category-service";
import { listPublishedCollections } from "@/modules/catalog/services/collection-service";
import { listPurchasableProductSlugs } from "@/modules/catalog/services/storefront-service";

// DB-backed: generate at request time, never from a build-time snapshot.
export const dynamic = "force-dynamic";

function absoluteUrl(path: string): string {
  return new URL(path, siteConfig.url).toString();
}

/**
 * Sitemap (DEC-004). Eligibility rules, all delegated to existing services —
 * none of the catalog rules are reimplemented here:
 *
 * - Static storefront entry points: `/`, `/products`, `/categories`, `/collections`.
 * - Category pages: every row from `category-service.listCategories()`
 *   (categories have no visibility flags — they are all public).
 * - Collection pages: every row from `listPublishedCollections()`.
 * - Product pages: every slug from `listPurchasableProductSlugs()`, which
 *   enforces the DEC-015 purchasable check (published, not disabled, not
 *   soft-deleted) in one lightweight query (PERF-002).
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [categories, collections, productSlugs] = await Promise.all([
    listCategories(),
    listPublishedCollections(),
    listPurchasableProductSlugs(),
  ]);

  return [
    { url: absoluteUrl("/") },
    { url: absoluteUrl("/products") },
    { url: absoluteUrl("/categories") },
    { url: absoluteUrl("/collections") },
    ...categories.map((category) => ({
      url: absoluteUrl(`/categories/${category.slug}`),
    })),
    ...collections.map((collection) => ({
      url: absoluteUrl(`/collections/${collection.slug}`),
    })),
    ...productSlugs.map((slug) => ({
      url: absoluteUrl(`/products/${slug}`),
    })),
  ];
}
