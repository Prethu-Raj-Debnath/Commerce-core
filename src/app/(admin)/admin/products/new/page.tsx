import type { Metadata } from "next";

import { AdminForbidden } from "@/components/admin/admin-forbidden";
import { PageHeader } from "@/components/admin/page-header";
import { ProductForm } from "@/components/admin/product-form";
import { authorizeAdminPage } from "@/lib/auth/server";
import * as categoryService from "@/modules/catalog/services/category-service";

export const metadata: Metadata = {
  title: "New Product | Commerce-Core Admin",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function NewAdminProductPage() {
  const auth = await authorizeAdminPage("/admin/products/new");
  if (!auth.authorized) return <AdminForbidden />;

  const categories = await categoryService.listCategories();

  return (
    <div className="space-y-8">
      <PageHeader
        backHref="/admin/products"
        backLabel="Back to products"
        title="New Product"
        description="Create a draft, then add media and product options from its detail page."
      />
      <ProductForm
        categories={categories.map((category) => ({
          id: category.id,
          name: category.name,
        }))}
      />
    </div>
  );
}
