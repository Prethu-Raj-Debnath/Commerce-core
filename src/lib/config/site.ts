/**
 * Site-wide application configuration.
 *
 * `currency` is the single store-wide currency of DEC-020: configured here,
 * not in the database, and applied uniformly to every price in the system.
 * Prices are always integer minor units (`1999` = $19.99) at the data layer.
 */
export const siteConfig = {
  name: "Commerce-Core",
  description:
    "A production-oriented e-commerce foundation for small and medium-sized businesses.",
  /** Public base URL (DEC-004 canonical URLs / sitemap build on this). */
  url: process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000",
  currency: {
    code: "USD",
    locale: "en-US",
  },
} as const;
