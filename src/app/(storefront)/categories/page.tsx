import type { Metadata } from "next";
import Link from "next/link";

import { listCategories } from "@/modules/catalog/services/category-service";

// DB-backed storefront pages render per request (see the home page).
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Categories",
  description: "Browse the store's category hierarchy.",
  alternates: { canonical: "/categories" },
};

type CategoryRow = {
  id: string;
  name: string;
  slug: string;
  parent_id: string | null;
};

type CategoryNode = {
  category: CategoryRow;
  children: CategoryNode[];
};

/**
 * Presentation-only grouping of `listCategories()`'s flat, name-ordered result
 * into the `parent_id` hierarchy the schema defines. The service already owns
 * the category rules (unique slugs, cycle prevention, deletion behavior); this
 * only shapes its output for display.
 */
function buildTree(categories: CategoryRow[]): CategoryNode[] {
  const nodes = new Map<string, CategoryNode>(
    categories.map((category) => [category.id, { category, children: [] }]),
  );
  const roots: CategoryNode[] = [];
  for (const category of categories) {
    const node = nodes.get(category.id);
    if (!node) {
      continue;
    }
    const parent = category.parent_id
      ? nodes.get(category.parent_id)
      : undefined;
    if (parent) {
      parent.children.push(node);
    } else {
      roots.push(node);
    }
  }
  return roots;
}

function CategoryNodeItem({ node }: { node: CategoryNode }) {
  return (
    <li>
      <Link
        href={`/categories/${node.category.slug}`}
        className="font-medium underline-offset-4 hover:underline"
      >
        {node.category.name}
      </Link>
      {node.children.length > 0 && (
        <ul className="mt-2 space-y-2 border-l pl-4">
          {node.children.map((child) => (
            <CategoryNodeItem key={child.category.id} node={child} />
          ))}
        </ul>
      )}
    </li>
  );
}

/**
 * Category index (Phase B). Server Component — reads categories directly
 * through `category-service.listCategories()` (DEC-030 pattern). The schema
 * has no category description field, so only names are shown; empty states
 * are explicit and data failures are deliberately not caught.
 */
export default async function CategoriesPage() {
  const categories = await listCategories();
  const tree = buildTree(categories);

  return (
    <div className="mx-auto w-full max-w-6xl space-y-8 px-4 py-10 sm:px-6">
      <h1 className="text-3xl font-semibold tracking-tight">Categories</h1>
      {tree.length === 0 ? (
        <p className="text-muted-foreground">No categories yet.</p>
      ) : (
        <nav aria-label="Category hierarchy">
          <ul className="space-y-4">
            {tree.map((node) => (
              <CategoryNodeItem key={node.category.id} node={node} />
            ))}
          </ul>
        </nav>
      )}
    </div>
  );
}
