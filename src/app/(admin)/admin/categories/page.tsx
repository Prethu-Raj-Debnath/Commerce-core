import type { Metadata } from "next";
import { and, count, eq, isNull } from "drizzle-orm";

import {
  AdminForbidden,
} from "@/components/admin/admin-forbidden";
import {
  CategoryManager,
  type AdminCategoryRow,
} from "@/components/admin/category-manager";
import { PageHeader } from "@/components/admin/page-header";
import { authorizeAdminPage } from "@/lib/auth/server";
import { db } from "@/lib/db/client";
import { productCategories, products } from "@/lib/db/schema";
import * as categoryService from "@/modules/catalog/services/category-service";

export const metadata: Metadata = {
  title: "Categories | Commerce-Core Admin",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function AdminCategoriesPage() {
  const auth = await authorizeAdminPage("/admin/categories");
  if (!auth.authorized) return <AdminForbidden />;

  const categories = await categoryService.listCategories();
  const productCounts = await db
    .select({
      categoryId: productCategories.category_id,
      productCount: count(products.id),
    })
    .from(productCategories)
    .innerJoin(
      products,
      and(
        eq(productCategories.product_id, products.id),
        isNull(products.deleted_at),
      ),
    )
    .groupBy(productCategories.category_id);

  const parentNames = new Map(
    categories.map((category) => [category.id, category.name]),
  );
  const counts = new Map(
    productCounts.map((row) => [row.categoryId, Number(row.productCount)]),
  );
  const rows: AdminCategoryRow[] = categories.map((category) => ({
    id: category.id,
    name: category.name,
    slug: category.slug,
    parentId: category.parent_id,
    parentName:
      category.parent_id === null
        ? null
        : (parentNames.get(category.parent_id) ?? null),
    productCount: counts.get(category.id) ?? 0,
  }));

  return (
    <div className="space-y-8">
      <PageHeader
        title="Categories"
        description="Organize products into hierarchical categories."
      />
      <CategoryManager categories={rows} />
    </div>
  );
}
