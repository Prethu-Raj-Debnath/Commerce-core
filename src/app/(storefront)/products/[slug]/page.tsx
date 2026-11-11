import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";

import { NotFoundError } from "@/lib/api/errors";
import { AddToCartForm } from "@/components/storefront/add-to-cart-form";
import { ProductGallery } from "@/components/storefront/product-gallery";
import { ProductJsonLd } from "@/components/storefront/product-json-ld";
import { ProductPrice } from "@/components/storefront/product-price";
import { ProductSelectionProvider } from "@/components/storefront/product-selection";
import { VariantPicker } from "@/components/storefront/variant-picker";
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

  const selectionVariants = product.variants.map((variant) => ({
    id: variant.id,
    label: variantLabel(variant, valueNames),
    price: variant.price,
    inStock: variant.inStock,
    lowStock: variant.lowStock,
    imageId: variant.image?.id ?? null,
    imageUrl: variant.image?.url ?? null,
  }));

  return (
    <article className="mx-auto w-full max-w-6xl space-y-10 px-4 py-8 sm:px-6">
      <ProductJsonLd product={product} />
      <nav aria-label="Breadcrumb" className="text-sm text-muted-foreground">
        <Link href="/" className="hover:text-foreground">
          Home
        </Link>
        {product.categories[0] && (
          <>
            <span aria-hidden="true"> / </span>
            <Link
              href={`/categories/${product.categories[0].slug}`}
              className="hover:text-foreground"
            >
              {product.categories[0].name}
            </Link>
          </>
        )}
        <span aria-hidden="true"> / </span>
        <span aria-current="page">{product.name}</span>
      </nav>
      <ProductSelectionProvider
        variants={selectionVariants}
        images={product.images}
      >
        <div className="grid gap-8 md:grid-cols-2 lg:gap-12">
          <ProductGallery productName={product.name} />

          <div className="space-y-6">
            <div className="space-y-2">
              <h1 className="text-2xl font-semibold tracking-tight md:text-4xl">
                {product.name}
              </h1>
              <ProductPrice />
              <VariantPicker />
            </div>

            <section aria-label="Add to cart">
              <AddToCartForm />
            </section>

            {product.description && (
              <p className="max-w-prose whitespace-pre-line text-base leading-7 text-foreground/80">
                {product.description}
              </p>
            )}
          </div>
        </div>
      </ProductSelectionProvider>
    </article>
  );
}
