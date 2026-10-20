import { siteConfig } from "@/lib/config/site";
import type { StorefrontProductDetail } from "@/modules/catalog/services/storefront-service";

/**
 * Schema.org Product structured data (DEC-004).
 *
 * Offer accuracy: every product has ≥1 variant (DEC-016), and price lives only
 * on variants. A single-variant product is represented as one `Offer`; a
 * multi-variant product is an `AggregateOffer` (low/high price + offer count) —
 * never a fabricated "the purchasable variant", since the catalog contract has
 * no notion of a default purchasable variant. Price and currency come from
 * DEC-020 (integer minor units + the site-wide currency config). Availability
 * is derived only from the contract's per-variant `inStock` booleans
 * (`InStock` when any variant is in stock, otherwise `OutOfStock`); inventory
 * quantities are never exposed. Fields the catalog cannot substantiate (brand,
 * sku, ratings, reviews) are omitted rather than invented.
 */

type JsonLd = Record<string, unknown>;

function priceText(minorUnits: number): string {
  return (minorUnits / 100).toFixed(2);
}

export function buildProductJsonLd(
  product: StorefrontProductDetail,
): JsonLd {
  const url = new URL(`/products/${product.slug}`, siteConfig.url).toString();
  const images = product.images.map((image) =>
    new URL(image.url, siteConfig.url).toString(),
  );
  const prices = product.variants.map((variant) => variant.price);
  const availability = product.variants.some((variant) => variant.inStock)
    ? "https://schema.org/InStock"
    : "https://schema.org/OutOfStock";

  const offers =
    product.variants.length === 1
      ? {
          "@type": "Offer",
          url,
          price: priceText(prices[0]),
          priceCurrency: siteConfig.currency.code,
          availability,
        }
      : {
          "@type": "AggregateOffer",
          url,
          lowPrice: priceText(Math.min(...prices)),
          highPrice: priceText(Math.max(...prices)),
          offerCount: product.variants.length,
          priceCurrency: siteConfig.currency.code,
          availability,
        };

  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name,
    ...(product.description ? { description: product.description } : {}),
    url,
    ...(images.length > 0 ? { image: images } : {}),
    offers,
  };
}

/**
 * Escape `<` so product text can never close the script element early
 * (`</script>`, `<!--`, etc.). `\u003c` is a valid JSON escape, so the parsed
 * value is unchanged.
 */
export function serializeJsonLd(data: JsonLd): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

export function ProductJsonLd({
  product,
}: {
  product: StorefrontProductDetail;
}) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{
        __html: serializeJsonLd(buildProductJsonLd(product)),
      }}
    />
  );
}
