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
    label:"fblabel",href:"www.facebook.com"
  }] as ReadonlyArray<{ label: string; href: string }>,
  /** Public base URL (DEC-004 canonical URLs / sitemap build on this). */
  url: process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000",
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
