/**
 * Storefront read layer (Phase B / B1).
 *
 * The single read path every public surface consumes — home, listing, category
 * pages, search, filters, sitemap, JSON-LD (DEC-029/DEC-030: Server Components
 * call services directly; no public read Route Handlers).
 *
 * Behavior established here (kept consistent for all storefront consumers):
 *
 * - **Visibility** is exactly `purchasableCondition()` (DEC-015): published,
 *   not disabled, not soft-deleted. Never redefined here. Drafts, disabled and
 *   soft-deleted products are invisible — including in detail lookups, which
 *   return the same `NotFoundError` as an unknown slug so existence is not
 *   leaked.
 * - **Detail lookup** is by `slug` (`getStorefrontProduct`). Pages map the
 *   `NotFoundError` to `notFound()`.
 * - **Search** (`q`, DEC-011): keyword matching over product **name and
 *   description only** (option values are not searched in V1) via the
 *   DB-maintained `products.search_vector` generated column, queried with
 *   `websearch_to_tsquery('english', …)`. Blank/whitespace queries are
 *   ignored entirely — they never narrow results. With `q`, ordering is by
 *   `ts_rank` DESC (relevance) using the same `created_at`/`id` tiebreaks, so
 *   pagination stays deterministic; without `q`, ordering is newest-first as
 *   before.
 * - **Ordering** (DEC-043): configurable storefront sorting with allowed
 *   values `newest`, `price-asc`, `price-desc`, `relevance`. Defaults:
 *   newest-first without `q`, relevance-first with `q`. When `sort` is
 *   `relevance` without `q`, it gracefully behaves like `newest`. Price sorts
 *   order by `agg.minPrice`. Every ordering appends the deterministic
 *   tiebreaks `created_at DESC, id DESC` so pagination never duplicates or
 *   skips products across pages.
 * - **Prices** are integer minor units (DEC-020) and product-level price is
 *   the **minimum variant price** (DEC-016: price lives only on variants).
 *   `minPrice`/`maxPrice` filters apply to that same aggregate, so cards and
 *   filtered results can never disagree.
 * - **Availability** is variant-level: a variant is `inStock` when its
 *   `inventory.quantity > 0`. A missing inventory row means quantity 0
 *   (Inventory's lazy materialisation — see `docs/architecture/backend.md`),
 *   so the queries COALESCE rather than inner-join; zero-stock products stay
 *   visible (PRD "out-of-stock handling") and `inStock` filters them instead.
 *   `lowStock` mirrors Inventory's `isLowStock` semantics (`quantity <=
 *   threshold`) and implies `inStock`. Exact quantities are deliberately not
 *   exposed to the public — booleans only. The `inventory` reads are a
 *   read-only join sanctioned by DEC-014; Catalog never writes stock.
 * - **Images** are ordered by `product_images.sort_order` (id tiebreak) and
 *   each variant resolves one effective image: its own `image_id` reference
 *   (DEC-017) or, when unset, the product's first gallery image.
 * - **Options** and option values are ordered by creation order (id tiebreak)
 *   — the order the admin defined them in, not alphabetical.
 * - **Pagination** is 1-based (`page`, `pageSize` capped at 100). `total` is
 *   the exact match count regardless of the requested page; a page past the
 *   end returns empty `items`, never an error. `minPrice > maxPrice` simply
 *   matches nothing. An unknown `categorySlug` matches nothing — pages that
 *   need a 404 look the category up through `category-service` first.
 * - **Category filtering** includes descendant categories (tree expanded in
 *   app code; the tree is shallow and small).
 */
import { and, asc, desc, eq, inArray, sql, type SQL } from "drizzle-orm";

import { NotFoundError } from "@/lib/api/errors";
import { db } from "@/lib/db/client";
import {
  categories,
  collectionProducts,
  collections,
  inventory,
  productCategories,
  productImages,
  products,
  variants,
} from "@/lib/db/schema";
import { purchasableCondition } from "../queries";
import {
  storefrontListQuerySchema,
  type StorefrontListInput,
  type StorefrontSort,
} from "../validation";

export type { StorefrontSort };

export type StorefrontImage = {
  id: string;
  url: string;
  altText: string | null;
  sortOrder: number;
};

export type StorefrontProductCard = {
  id: string;
  slug: string;
  name: string;
  primaryImage: StorefrontImage | null;
  minPrice: number;
  inStock: boolean;
};

export type StorefrontListResult = {
  items: StorefrontProductCard[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};

export type StorefrontOptionValue = {
  id: string;
  value: string;
};

export type StorefrontOption = {
  id: string;
  name: string;
  values: StorefrontOptionValue[];
};

export type StorefrontVariant = {
  id: string;
  sku: string;
  price: number;
  image: StorefrontImage | null;
  optionValueIds: string[];
  inStock: boolean;
  lowStock: boolean;
};

export type StorefrontProductDetail = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  categories: { id: string; name: string; slug: string }[];
  images: StorefrontImage[];
  options: StorefrontOption[];
  variants: StorefrontVariant[];
};

/**
 * Per-product aggregate over variants — the one definition of product-level
 * price (minimum variant price, DEC-016) and availability (any variant with
 * stock). Built as a joined subquery, not correlated select expressions:
 * Drizzle renders column references without table qualifiers inside select
 * fields, which makes correlated subqueries ambiguous on shared column names.
 * Missing inventory rows are LEFT JOINed and COALESCEd to 0.
 */
function variantAggregate() {
  return db
    .select({
      productId: variants.product_id,
      minPrice: sql<number>`min(${variants.price})`.as("min_price"),
      hasStock: sql<boolean>`bool_or(coalesce(${inventory.quantity}, 0) > 0)`.as(
        "has_stock",
      ),
    })
    .from(variants)
    .leftJoin(inventory, eq(inventory.variant_id, variants.id))
    .groupBy(variants.product_id)
    .as("variant_agg");
}

function byCreatedAtThenId(
  a: { created_at: Date; id: string },
  b: { created_at: Date; id: string },
): number {
  const delta = a.created_at.getTime() - b.created_at.getTime();
  return delta !== 0 ? delta : a.id.localeCompare(b.id);
}

function toImage(row: {
  id: string;
  url: string;
  alt_text: string | null;
  sort_order: number;
}): StorefrontImage {
  return {
    id: row.id,
    url: row.url,
    altText: row.alt_text,
    sortOrder: row.sort_order,
  };
}

function bySortOrderThenId(
  a: { sort_order: number; id: string },
  b: { sort_order: number; id: string },
): number {
  return a.sort_order !== b.sort_order
    ? a.sort_order - b.sort_order
    : a.id.localeCompare(b.id);
}

/** Category tree expansion: the category itself plus all descendants. */
async function collectCategoryIds(rootId: string): Promise<string[]> {
  const ids = [rootId];
  let frontier = [rootId];

  while (frontier.length > 0) {
    const children = await db
      .select({ id: categories.id })
      .from(categories)
      .where(inArray(categories.parent_id, frontier));

    frontier = children
      .map((row) => row.id)
      .filter((id) => !ids.includes(id));
    ids.push(...frontier);
  }

  return ids;
}

async function resolveCategoryIds(
  categorySlug: string,
): Promise<string[] | null> {
  const [root] = await db
    .select({ id: categories.id })
    .from(categories)
    .where(eq(categories.slug, categorySlug))
    .limit(1);

  return root ? collectCategoryIds(root.id) : null;
}

async function resolvePublishedCollectionId(
  collectionSlug: string,
): Promise<string | null> {
  const [root] = await db
    .select({ id: collections.id })
    .from(collections)
    .where(
      and(
        eq(collections.slug, collectionSlug),
        eq(collections.is_published, true),
      ),
    )
    .limit(1);

  return root ? root.id : null;
}

export async function listStorefrontProducts(
  input: StorefrontListInput = {},
): Promise<StorefrontListResult> {
  const query = storefrontListQuerySchema.parse(input);

  const conditions: (SQL | undefined)[] = [purchasableCondition()];

  if (query.categorySlug !== undefined) {
    const categoryIds = await resolveCategoryIds(query.categorySlug);
    if (categoryIds === null) {
      // Unknown category: match nothing (pages that need a 404 resolve the
      // category explicitly through category-service).
      return {
        items: [],
        page: query.page,
        pageSize: query.pageSize,
        total: 0,
        totalPages: 0,
      };
    }
    conditions.push(
      sql`exists (
        select 1 from ${productCategories}
        where ${productCategories.product_id} = ${products.id}
          and ${inArray(productCategories.category_id, categoryIds)}
      )`,
    );
  }

  let collectionId: string | null = null;
  if (query.collectionSlug !== undefined) {
    collectionId = await resolvePublishedCollectionId(query.collectionSlug);
    if (collectionId === null) {
      // Unknown or unpublished collection: match nothing (DEC-044)
      return {
        items: [],
        page: query.page,
        pageSize: query.pageSize,
        total: 0,
        totalPages: 0,
      };
    }
    conditions.push(
      sql`exists (
        select 1 from ${collectionProducts}
        where ${collectionProducts.product_id} = ${products.id}
          and ${collectionProducts.collection_id} = ${collectionId}
      )`,
    );
  }

  // Inner join is safe for purchasable products: publish guarantees ≥1
  // variant (DEC-019) and delete/unlink guards keep it true (DEC-019a).
  const agg = variantAggregate();

  // Search dimension (DEC-011): name + description only, through the DB-
  // maintained `search_vector` column (same `english` config as its
  // definition). A blank/whitespace query is ignored entirely — never a
  // restrictive empty-tsquery match.
  const searchQuery =
    query.q !== undefined && query.q !== ""
      ? sql`websearch_to_tsquery('english', ${query.q})`
      : null;
  if (searchQuery) {
    conditions.push(sql`${products.search_vector} @@ ${searchQuery}`);
  }

  if (query.minPrice !== undefined) {
    conditions.push(sql`${agg.minPrice} >= ${query.minPrice}`);
  }
  if (query.maxPrice !== undefined) {
    conditions.push(sql`${agg.minPrice} <= ${query.maxPrice}`);
  }
  if (query.inStock !== undefined) {
    conditions.push(query.inStock ? sql`${agg.hasStock}` : sql`not ${agg.hasStock}`);
  }

  const where = and(...conditions);

  const [countRow] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(products)
    .innerJoin(agg, eq(agg.productId, products.id))
    .where(where);
  const total = countRow?.total ?? 0;

  const defaultSort = collectionId
    ? "featured"
    : searchQuery
      ? "relevance"
      : "newest";
  const effectiveSort = query.sort ?? defaultSort;
  const orderClauses: SQL[] = [];
  if (effectiveSort === "featured" && collectionId) {
    orderClauses.push(
      asc(
        sql`(select ${collectionProducts.sort_order} from ${collectionProducts} where ${collectionProducts.product_id} = ${products.id} and ${collectionProducts.collection_id} = ${collectionId})`,
      ),
    );
  } else if (effectiveSort === "price-asc") {
    orderClauses.push(asc(agg.minPrice));
  } else if (effectiveSort === "price-desc") {
    orderClauses.push(desc(agg.minPrice));
  } else if (effectiveSort === "relevance" && searchQuery) {
    orderClauses.push(
      desc(sql`ts_rank(${products.search_vector}, ${searchQuery})`),
    );
  }
  // All sort orders keep created_at DESC, id DESC tiebreak for deterministic pagination (DEC-043, DEC-045).
  orderClauses.push(desc(products.created_at), desc(products.id));

  const rows = await db
    .select({
      id: products.id,
      slug: products.slug,
      name: products.name,
      minPrice: agg.minPrice,
      inStock: agg.hasStock,
    })
    .from(products)
    .innerJoin(agg, eq(agg.productId, products.id))
    .where(where)
    .orderBy(...orderClauses)
    .limit(query.pageSize)
    .offset((query.page - 1) * query.pageSize);

  const items: StorefrontProductCard[] = [];
  if (rows.length > 0) {
    const images = await db
      .select()
      .from(productImages)
      .where(inArray(productImages.product_id, rows.map((row) => row.id)))
      .orderBy(asc(productImages.sort_order), asc(productImages.id));

    const primaryByProduct = new Map<string, StorefrontImage>();
    for (const image of images) {
      if (!primaryByProduct.has(image.product_id)) {
        primaryByProduct.set(image.product_id, toImage(image));
      }
    }

    for (const row of rows) {
      items.push({
        id: row.id,
        slug: row.slug,
        name: row.name,
        primaryImage: primaryByProduct.get(row.id) ?? null,
        // Purchasable products always have ≥1 variant (DEC-019/DEC-019a), so
        // minPrice is never null for a row that reaches here.
        minPrice: row.minPrice ?? 0,
        inStock: row.inStock,
      });
    }
  }

  return {
    items,
    page: query.page,
    pageSize: query.pageSize,
    total,
    totalPages: total === 0 ? 0 : Math.ceil(total / query.pageSize),
  };
}

/**
 * Lightweight slug projection for `/sitemap.xml` (PERF-002). Enforces the exact
 * same `purchasableCondition()` (DEC-015) without scanning variants, inventory,
 * or images across multiple paginated round-trips.
 */
export async function listPurchasableProductSlugs(): Promise<string[]> {
  const rows = await db
    .select({ slug: products.slug })
    .from(products)
    .where(purchasableCondition())
    .orderBy(desc(products.created_at), desc(products.id));

  return rows.map((row) => row.slug);
}

export async function getStorefrontProduct(
  slug: string,
): Promise<StorefrontProductDetail> {
  const product = await db.query.products.findFirst({
    where: and(eq(products.slug, slug), purchasableCondition()),
    with: {
      categories: { with: { category: true } },
      images: true,
      options: { with: { values: true } },
      variants: { with: { optionValues: true, inventory: true } },
    },
  });

  if (!product) {
    // Same error for "does not exist" and "not publicly visible" so drafts,
    // disabled, and soft-deleted products are not leaked.
    throw new NotFoundError("Product not found.");
  }

  const images = product.images.slice().sort(bySortOrderThenId);
  const imageById = new Map(images.map((image) => [image.id, image]));

  const options: StorefrontOption[] = product.options
    .slice()
    .sort(byCreatedAtThenId)
    .map((option) => ({
      id: option.id,
      name: option.name,
      values: option.values.slice().sort(byCreatedAtThenId).map((value) => ({
        id: value.id,
        value: value.value,
      })),
    }));

  const variantsOut: StorefrontVariant[] = product.variants
    .slice()
    .sort(byCreatedAtThenId)
    .map((variant) => {
      const quantity = variant.inventory?.quantity ?? 0;
      const threshold = variant.inventory?.low_stock_threshold ?? 0;
      const inStock = quantity > 0;
      // Mirrors Inventory's isLowStock (quantity <= threshold). Inlined, not
      // imported: Catalog must not call into Inventory (modules.md).
      const lowStock = inStock && quantity <= threshold;

      const referenced =
        variant.image_id !== null ? imageById.get(variant.image_id) : undefined;

      return {
        id: variant.id,
        sku: variant.sku,
        price: variant.price,
        image: referenced
          ? toImage(referenced)
          : (images[0] ? toImage(images[0]) : null),
        optionValueIds: variant.optionValues
          .map((link) => link.option_value_id)
          .sort(),
        inStock,
        lowStock,
      };
    });

  return {
    id: product.id,
    slug: product.slug,
    name: product.name,
    description: product.description,
    categories: product.categories
      .map((link) => ({
        id: link.category.id,
        name: link.category.name,
        slug: link.category.slug,
      }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    images: images.map(toImage),
    options,
    variants: variantsOut,
  };
}
