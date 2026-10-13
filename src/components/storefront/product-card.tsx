import Image from "next/image";
import Link from "next/link";

import { formatPrice } from "@/lib/utils";
import type { StorefrontProductCard } from "@/modules/catalog/services/storefront-service";

/**
 * Storefront product card: primary image (first by `sort_order`), name,
 * minimum variant price (DEC-016/DEC-020), and an out-of-stock note. Zero-stock
 * products stay visible per the PRD's out-of-stock handling — availability
 * comes from B1's read service and is not recomputed here.
 */
export function ProductCard({ product }: { product: StorefrontProductCard }) {
  return (
    <li>
      <Link
        href={`/products/${product.slug}`}
        className="group block rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {product.primaryImage ? (
          <Image
            src={product.primaryImage.url}
            alt={product.primaryImage.altText ?? product.name}
            width={480}
            height={480}
            className="aspect-square w-full rounded-lg object-cover"
          />
        ) : (
          <div
            aria-hidden="true"
            className="aspect-square w-full rounded-lg bg-muted"
          />
        )}
        <div className="mt-2 space-y-1">
          <h3 className="text-sm font-medium group-hover:underline">
            {product.name}
          </h3>
          <p className="text-sm text-muted-foreground">
            {formatPrice(product.minPrice)}
          </p>
          {!product.inStock && (
            <p className="text-xs text-muted-foreground">Out of stock</p>
          )}
        </div>
      </Link>
    </li>
  );
}
