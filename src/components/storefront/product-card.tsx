import Image from "next/image";
import Link from "next/link";

import { formatPrice } from "@/lib/utils";
import type { StorefrontProductCard } from "@/modules/catalog/services/storefront-service";

/**
 * Storefront product card: primary image (first by `sort_order`), name,
 * minimum variant price (DEC-016/DEC-020), and an out-of-stock note. Zero-stock
 * products stay visible per the PRD's out-of-stock handling — availability
 * comes from B1's read service and is not recomputed here.
 *
 * `headingLevel` keeps the document outline sequential: listing pages that put
 * cards straight under the page `h1` pass "h2"; sections nested under an `h2`
 * keep the default "h3".
 */
export function ProductCard({
  product,
  headingLevel = "h3",
}: {
  product: StorefrontProductCard;
  headingLevel?: "h2" | "h3";
}) {
  const Heading = headingLevel;

  return (
    <li>
      <Link
        href={`/products/${product.slug}`}
        className="group block rounded-lg focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <div className="relative aspect-square overflow-hidden rounded-xl bg-muted">
          {product.primaryImage && (
            <Image
              src={product.primaryImage.url}
              alt={product.primaryImage.altText ?? product.name}
              width={480}
              height={480}
              className="h-full w-full object-contain p-3 transition-transform duration-300 group-hover:scale-105"
            />
          )}
          {!product.inStock && (
            <span className="absolute left-2 top-2 rounded-full bg-background/90 px-2 py-0.5 text-xs font-medium">
              Out of stock
            </span>
          )}
        </div>
        <div className="mt-2 space-y-1">
          <Heading className="text-sm text-foreground line-clamp-2">
            {product.name}
          </Heading>
          <p className="text-sm font-semibold text-foreground">
            {formatPrice(product.minPrice)}
          </p>
        </div>
      </Link>
    </li>
  );
}
