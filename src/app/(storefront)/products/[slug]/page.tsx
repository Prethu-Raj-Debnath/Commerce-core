import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";

import { NotFoundError } from "@/lib/api/errors";
import { formatPrice } from "@/lib/utils";
import { AddToCartForm } from "@/components/storefront/add-to-cart-form";
import { ProductJsonLd } from "@/components/storefront/product-json-ld";
import { getStorefrontProduct } from "@/modules/catalog/services/storefront-service";
import type { StorefrontVariant } from "@/modules/catalog/services/storefront-service";

// DB-backed storefront pages render per request (see the home page).
export const dynamic = "force-dynamic";

type ProductPageProps = {
  params: Promise<{ slug: string }>;
};

/**
 * Shared between `generateMetadata` and the page so both see the same product
 * (one query per request) and both 404 identically. Only `NotFoundError` maps
 * to `notFound()` — anything else surfaces as a genuine failure.
 */
const loadProduct = cache(async (slug: string) => {
  try {
    return await getStorefrontProduct(slug);
  } catch (error) {
    if (error instanceof NotFoundError) {
      notFound();
    }
    throw error;
  }
});

/**
 * Display-only label helpers. All visibility, price, inventory, and
 * image-selection semantics stay in B1's read service — these only format its
 * contract for presentation.
 */
function variantLabel(
  variant: StorefrontVariant,
  valueNames: Map<string, string>,
): string {
  const parts = variant.optionValueIds
    .map((id) => valueNames.get(id))
    .filter((name): name is string => name !== undefined);
  return parts.length > 0 ? parts.join(" / ") : "Default";
}

function availabilityLabel(variant: {
  inStock: boolean;
  lowStock: boolean;
}): string {
  if (!variant.inStock) {
    return "Out of stock";
  }
  return variant.lowStock ? "Low stock" : "In stock";
}

export async function generateMetadata({
  params,
}: ProductPageProps): Promise<Metadata> {
  const product = await loadProduct((await params).slug);

  return {
    title: product.name,
    ...(product.description
      ? { description: product.description.slice(0, 160) }
      : {}),
    alternates: { canonical: `/products/${product.slug}` },
  };
}

export default async function ProductPage({ params }: ProductPageProps) {
  const product = await loadProduct((await params).slug);

  const valueNames = new Map<string, string>();
  for (const option of product.options) {
    for (const value of option.values) {
      valueNames.set(value.id, `${option.name}: ${value.value}`);
    }
  }

  const [mainImage, ...moreImages] = product.images;
  const singleVariant =
    product.variants.length === 1 ? product.variants[0] : null;

  // DEC-016: the product-level price is the minimum variant price — the same
  // number the listing cards show. (The detail DTO carries only per-variant
  // prices; this is display aggregation of the contract's own rule, not a
  // second pricing implementation.)
  const prices = [...new Set(product.variants.map((variant) => variant.price))];
  const priceText =
    prices.length === 1
      ? formatPrice(prices[0])
      : `From ${formatPrice(Math.min(...prices))}`;

  // Add-to-cart offers only variants B1 already reports as in stock, reusing
  // this page's existing label formatter rather than defining a second one.
  const purchasableVariants = product.variants
    .filter((variant) => variant.inStock)
    .map((variant) => ({
      id: variant.id,
      label: variantLabel(variant, valueNames),
    }));

  return (
    <article className="mx-auto w-full max-w-6xl space-y-10 px-4 py-10 sm:px-6">
      <ProductJsonLd product={product} />
      <div className="grid gap-8 md:grid-cols-2">
        <section aria-label="Product images" className="space-y-3">
          {mainImage ? (
            <>
              <Image
                src={mainImage.url}
                alt={mainImage.altText ?? product.name}
                width={720}
                height={720}
                priority
                className="aspect-square w-full rounded-lg object-cover"
              />
              {moreImages.length > 0 && (
                <ul className="flex flex-wrap gap-2">
                  {moreImages.map((image) => (
                    <li key={image.id}>
                      <Image
                        src={image.url}
                        alt={image.altText ?? ""}
                        width={96}
                        height={96}
                        className="aspect-square w-24 rounded-md object-cover"
                      />
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : (
            <div
              aria-hidden="true"
              className="aspect-square w-full rounded-lg bg-muted"
            />
          )}
        </section>

        <div className="space-y-6">
          <div className="space-y-2">
            <h1 className="text-3xl font-semibold tracking-tight">
              {product.name}
            </h1>
            <p className="text-lg text-muted-foreground">{priceText}</p>
            {singleVariant && (
              <p className="text-sm text-muted-foreground">
                {availabilityLabel(singleVariant)}
              </p>
            )}
          </div>

          <section aria-label="Add to cart">
            <AddToCartForm variants={purchasableVariants} />
          </section>

          {product.description && (
            <p className="max-w-prose whitespace-pre-line leading-7 text-muted-foreground">
              {product.description}
            </p>
          )}

          {product.categories.length > 0 && (
            <p className="text-sm text-muted-foreground">
              In:{" "}
              {product.categories.map((category, index) => (
                <span key={category.id}>
                  {index > 0 && ", "}
                  <Link
                    href={`/categories/${category.slug}`}
                    className="underline hover:text-foreground"
                  >
                    {category.name}
                  </Link>
                </span>
              ))}
            </p>
          )}

          {product.options.length > 0 && (
            <section aria-labelledby="options-heading" className="space-y-2">
              <h2 id="options-heading" className="text-lg font-semibold">
                Options
              </h2>
              <dl className="space-y-1 text-sm">
                {product.options.map((option) => (
                  <div key={option.id} className="flex gap-2">
                    <dt className="font-medium">{option.name}</dt>
                    <dd className="text-muted-foreground">
                      {option.values.map((value) => value.value).join(", ")}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          )}
        </div>
      </div>

      {product.variants.length > 1 && (
        <section aria-labelledby="variants-heading" className="space-y-3">
          <h2 id="variants-heading" className="text-xl font-semibold">
            Variants
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <caption className="sr-only">
                Available variants of {product.name}
              </caption>
              <thead>
                <tr className="border-b text-left">
                  <th scope="col" className="py-2 pr-4 font-medium">
                    Variant
                  </th>
                  <th scope="col" className="py-2 pr-4 font-medium">
                    Price
                  </th>
                  <th scope="col" className="py-2 font-medium">
                    Availability
                  </th>
                </tr>
              </thead>
              <tbody>
                {product.variants.map((variant) => (
                  <tr key={variant.id} className="border-b last:border-0">
                    <td className="py-2 pr-4">
                      <span className="flex items-center gap-2">
                        {variant.image && (
                          <Image
                            src={variant.image.url}
                            alt=""
                            width={40}
                            height={40}
                            className="aspect-square w-10 rounded object-cover"
                          />
                        )}
                        {variantLabel(variant, valueNames)}
                      </span>
                    </td>
                    <td className="py-2 pr-4">{formatPrice(variant.price)}</td>
                    <td className="py-2">{availabilityLabel(variant)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </article>
  );
}
