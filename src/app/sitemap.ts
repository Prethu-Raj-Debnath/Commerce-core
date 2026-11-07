import type { MetadataRoute } from "next";

import { siteConfig } from "@/lib/config/site";
import { listCategories } from "@/modules/catalog/services/category-service";
import { listPublishedCollections } from "@/modules/catalog/services/collection-service";
import { listStorefrontProducts } from "@/modules/catalog/services/storefront-service";

// DB-backed: generate at request time, never from a build-time snapshot.
export const dynamic = "force-dynamic";

const PAGE_SIZE = 100;

function absoluteUrl(path: string): string {
  return new URL(path, siteConfig.url).toString();
}

/**
 * Sitemap (DEC-004). Eligibility rules, all delegated to existing services —
 * none of the catalog rules are reimplemented here:
 *
 * - Static storefront entry points: `/`, `/products`, `/categories`.
 * - Category pages: every row from `category-service.listCategories()`
 *   (categories have no visibility flags — they are all public).
 * - Product pages: every item from `listStorefrontProducts`, which already
 *   enforces the DEC-015 purchasable check (published, not disabled, not
 *   soft-deleted). Pages are walked so the sitemap lists products directly
 *   rather than relying on pagination to be discovered.
 *
 * Excluded by construction: drafts/disabled/deleted products, search URLs,
 * filtered listing variants, and pagination URLs (`?page=…`).
 * `lastModified` is intentionally omitted: the storefront read DTO exposes no
 * trustworthy per-page modification timestamp, and inventing one is not
 * acceptable.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const categories = await listCategories();
  const collections = await listPublishedCollections();

  const productSlugs: string[] = [];
  for (let page = 1; ; page += 1) {
    const result = await listStorefrontProducts({ page, pageSize: PAGE_SIZE });
    productSlugs.push(...result.items.map((item) => item.slug));
    if (page >= result.totalPages) {
      break;
    }
  }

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
