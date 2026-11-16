import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { AdminForbidden } from "@/components/admin/admin-forbidden";
import { PageHeader } from "@/components/admin/page-header";
import { ProductForm } from "@/components/admin/product-form";
import { StatusBadge } from "@/components/admin/status-badge";
import { NotFoundError } from "@/lib/api/errors";
import { authorizeAdminPage } from "@/lib/auth/server";
import * as categoryService from "@/modules/catalog/services/category-service";
import * as productService from "@/modules/catalog/services/product-service";

export const metadata: Metadata = {
  title: "Product | Commerce-Core Admin",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type ProductDetailPageProps = {
  params: Promise<{ id: string }>;
};

export default async function AdminProductDetailPage({
  params,
}: ProductDetailPageProps) {
  const { id } = await params;
  const auth = await authorizeAdminPage(`/admin/products/${id}`);
  if (!auth.authorized) return <AdminForbidden />;
  if (!UUID_PATTERN.test(id)) notFound();

  let product: Awaited<ReturnType<typeof productService.getProduct>>;
  try {
    product = await productService.getProduct(id);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }
  const categories = await categoryService.listCategories();

  return (
    <div className="space-y-8">
      <PageHeader
        title={product.name}
        description="Edit details, images, options and variants."
        backHref="/admin/products"
        backLabel="Back to products"
        actions={
          <div className="flex items-center gap-2">
            <StatusBadge
              tone={product.status === "published" ? "success" : "neutral"}
            >
              {product.status === "published" ? "Published" : "Draft"}
            </StatusBadge>
            {product.is_disabled && (
              <StatusBadge tone="danger">Disabled</StatusBadge>
            )}
          </div>
        }
      />
      <ProductForm
        categories={categories.map((category) => ({
          id: category.id,
          name: category.name,
        }))}
        product={{
          id: product.id,
          name: product.name,
          slug: product.slug,
          description: product.description,
          status: product.status,
          isDisabled: product.is_disabled,
          categoryIds: product.categories.map((entry) => entry.category.id),
          images: product.images.map((image) => ({
            id: image.id,
            url: image.url,
            altText: image.alt_text,
            sortOrder: image.sort_order,
          })),
          options: product.options.map((option) => ({
            id: option.id,
            name: option.name,
            values: option.values.map((value) => ({
              id: value.id,
              value: value.value,
            })),
          })),
          variants: product.variants.map((variant) => ({
            id: variant.id,
            sku: variant.sku,
            price: variant.price,
            optionValueIds: variant.optionValues.map(
              (value) => value.option_value_id,
            ),
          })),
        }}
      />
    </div>
  );
}
