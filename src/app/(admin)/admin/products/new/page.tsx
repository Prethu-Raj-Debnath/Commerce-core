import type { Metadata } from "next";
import Link from "next/link";

import { AdminForbidden } from "@/components/admin/admin-forbidden";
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
      <header className="space-y-2">
        <Link
          href="/admin/products"
          className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          ← Back to products
        </Link>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">
          New Product
        </h1>
        <p className="text-sm text-muted-foreground">
          Create a draft, then add media and product options from its detail page.
        </p>
      </header>
      <ProductForm
        categories={categories.map((category) => ({
          id: category.id,
          name: category.name,
        }))}
      />
    </div>
  );
}
