import type { MetadataRoute } from "next";

import { siteConfig } from "@/lib/config/site";

/**
 * Robots policy (DEC-004).
 *
 * Only genuinely private areas are disallowed: `/admin` (role-guarded admin
 * surface) and `/api/` (JSON endpoints). Search and filtered storefront URLs
 * stay crawlable on purpose — they are excluded from search results via their
 * own `noindex` metadata, which a robots.txt disallow would prevent crawlers
 * from ever seeing. No public product/category page, static asset, or auth
 * page is blocked.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: ["/admin", "/api/"],
      },
    ],
    sitemap: new URL("/sitemap.xml", siteConfig.url).toString(),
  };
}
