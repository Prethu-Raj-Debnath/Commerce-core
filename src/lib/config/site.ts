/**
 * Resolves the canonical public base URL (DEC-004, DEC-055).
 *
 * Uses trimmed truthiness (`||`) rather than nullish coalescing (`??`) so an
 * empty or whitespace-only `APP_URL=""` falls back cleanly instead of producing
 * an empty URL that crashes `new URL(siteConfig.url)` at runtime.
 */
export function resolveSiteUrl(
  env: Record<string, string | undefined> = process.env,
): string {
  const raw =
    env.APP_URL?.trim() ||
    env.NEXT_PUBLIC_APP_URL?.trim() ||
    "http://localhost:3000";

  return raw.replace(/\/+$/, "");
}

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
  /** Fill these in; empty values are hidden in the footer. */
  supportEmail: "prethuraj2002@gmail.com",
  social: [{
    label:"Facebook",href:"https://www.facebook.com/prethu.raj.debnath/"
  },
{
  label:"X",href:"https://x.com/R85902Raj"
},
{
  label:"Github",href:"https://github.com/Prethu-Raj-Debnath"
},
{
  label:"LinkedIn",href:"https://www.linkedin.com/in/prethu-raj-debnath/"
}
] as ReadonlyArray<{ label: string; href: string }>,
  /**
   * Public base URL (DEC-004 canonical URLs / sitemap build on this).
   * APP_URL is server-only (not exposed to the browser); NEXT_PUBLIC_APP_URL
   * stays as a fallback for older local setups. siteConfig.url must only be
   * used in server code.
   */
  url: resolveSiteUrl(),
  /**
   * Display timezone for all dates. Vercel runs in UTC, so dates must be
   * formatted explicitly in the store's timezone. Analytics bucketing
   * (DEC-048) is unchanged.
   */
  timeZone: "Asia/Dhaka",
  /** Visual theme: atelier | botanical | cobalt | obsidian. */
  theme: "atelier",
  currency: {
    code: "USD",
    locale: "en-US",
  },
  /**
   * V1 flat-rate shipping (DEC-012, DEC-031). This amount is a placeholder for
   * the store owner to set; there is no free-shipping threshold in V1.
   */
  shipping: {
    flatRateMinorUnits: 500,
  },
} as const;
