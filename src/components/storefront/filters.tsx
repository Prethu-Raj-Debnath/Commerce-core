import { z } from "zod";

import {
  storefrontListQuerySchema,
  storefrontSortSchema,
  type StorefrontSort,
} from "@/modules/catalog/validation";

/**
 * Storefront filter URL semantics, shared by `/products` and
 * `/categories/[slug]` so the two pages cannot drift apart.
 *
 * URL parameters: `categorySlug`, `minPrice`, `maxPrice`, `inStock` (+ `page`,
 * handled by the pagination module). One deliberate unit boundary: **URL
 * prices are in major units** (store currency, up to 2 decimals — "25.50"),
 * because a JavaScript-free GET form submits exactly what a human types. The
 * catalog contract's `minPrice`/`maxPrice` stay integer **minor** units
 * (DEC-020 data layer), so values are converted once here when the service is
 * called. Nothing else reinterprets prices.
 *
 * Validation follows the existing conventions (page numbers, `q`):
 * - An empty or whitespace-only value means "absent" — plain GET forms submit
 *   empty strings for untouched inputs.
 * - A duplicated parameter or a malformed value is invalid: that filter is
 *   dropped (never a wrong-result filter) and `ignored` is set so the page can
 *   say so instead of failing silently. Valid filters in the same URL still
 *   apply.
 * - A range whose minimum exceeds its maximum is not silently rewritten: the
 *   service (by contract) matches nothing, `contradictoryRange` is set, and
 *   the page explains the empty result.
 */

export type FilterValues = {
  categorySlug?: string;
  minPrice?: string;
  maxPrice?: string;
  inStock?: "true" | "false";
  sort?: StorefrontSort;
  q?: string;
};

/** The catalog contract's units (integer minor units, string availability —
 * `storefrontListQuerySchema` transforms `"true"`/`"false"` internally). */
export type ServiceFilters = {
  categorySlug?: string;
  minPrice?: number;
  maxPrice?: number;
  inStock?: "true" | "false";
  sort?: StorefrontSort;
  q?: string;
};

export type ResolvedFilters = {
  values: FilterValues;
  service: ServiceFilters;
  ignored: boolean;
  contradictoryRange: boolean;
};

const priceParamSchema = z.string().regex(/^\d{1,9}(\.\d{1,2})?$/);

function priceToMinorUnits(value: string): number {
  return Math.round(Number.parseFloat(value) * 100);
}

type RawParam = { raw?: string; invalid: boolean };

function rawValue(
  searchParams: Record<string, string | string[] | undefined>,
  key: string,
): RawParam {
  const value = searchParams[key];
  if (value === undefined) {
    return { invalid: false };
  }
  if (Array.isArray(value)) {
    return { invalid: true };
  }
  const trimmed = value.trim();
  return trimmed === ""
    ? { invalid: false }
    : { raw: trimmed, invalid: false };
}

export function resolveFilters(
  searchParams: Record<string, string | string[] | undefined>,
): ResolvedFilters {
  const values: FilterValues = {};
  const service: ServiceFilters = {};
  let ignored = false;

  const category = rawValue(searchParams, "categorySlug");
  if (category.invalid) {
    ignored = true;
  } else if (category.raw !== undefined) {
    const parsed = storefrontListQuerySchema
      .pick({ categorySlug: true })
      .safeParse({ categorySlug: category.raw });
    if (parsed.success) {
      values.categorySlug = category.raw;
      service.categorySlug = parsed.data.categorySlug;
    } else {
      ignored = true;
    }
  }

  const stock = rawValue(searchParams, "inStock");
  if (stock.invalid) {
    ignored = true;
  } else if (stock.raw !== undefined) {
    const parsed = storefrontListQuerySchema
      .pick({ inStock: true })
      .safeParse({ inStock: stock.raw });
    if (parsed.success) {
      values.inStock = stock.raw as "true" | "false";
      service.inStock = stock.raw as "true" | "false";
    } else {
      ignored = true;
    }
  }

  for (const key of ["minPrice", "maxPrice"] as const) {
    const param = rawValue(searchParams, key);
    if (param.invalid) {
      ignored = true;
    } else if (param.raw !== undefined) {
      const parsed = priceParamSchema.safeParse(param.raw);
      if (parsed.success) {
        values[key] = param.raw;
        service[key] = priceToMinorUnits(parsed.data);
      } else {
        ignored = true;
      }
    }
  }

  const sortParam = rawValue(searchParams, "sort");
  if (sortParam.invalid) {
    ignored = true;
  } else if (sortParam.raw !== undefined) {
    const parsed = storefrontSortSchema.safeParse(sortParam.raw);
    if (parsed.success) {
      values.sort = parsed.data;
      service.sort = parsed.data;
    } else {
      ignored = true;
    }
  }

  const qParam = rawValue(searchParams, "q");
  if (qParam.invalid) {
    ignored = true;
  } else if (qParam.raw !== undefined) {
    const parsed = storefrontListQuerySchema
      .pick({ q: true })
      .safeParse({ q: qParam.raw });
    if (parsed.success && parsed.data.q) {
      values.q = parsed.data.q;
      service.q = parsed.data.q;
    } else {
      ignored = true;
    }
  }

  const contradictoryRange =
    service.minPrice !== undefined &&
    service.maxPrice !== undefined &&
    service.minPrice > service.maxPrice;

  return { values, service, ignored, contradictoryRange };
}

export function hasActiveFilters(values: FilterValues): boolean {
  return (
    values.categorySlug !== undefined ||
    values.minPrice !== undefined ||
    values.maxPrice !== undefined ||
    values.inStock !== undefined ||
    values.sort !== undefined ||
    values.q !== undefined
  );
}

/** Applied filter values as validated URL parameters (for pagination links). */
export function filterLinkParams(
  values: FilterValues,
): Record<string, string> {
  const params: Record<string, string> = {};
  if (values.categorySlug !== undefined) {
    params.categorySlug = values.categorySlug;
  }
  if (values.minPrice !== undefined) {
    params.minPrice = values.minPrice;
  }
  if (values.maxPrice !== undefined) {
    params.maxPrice = values.maxPrice;
  }
  if (values.inStock !== undefined) {
    params.inStock = values.inStock;
  }
  if (values.sort !== undefined) {
    params.sort = values.sort;
  }
  if (values.q !== undefined) {
    params.q = values.q;
  }
  return params;
}

/**
 * Accessible GET filter form — no client-side JavaScript. Submitting resets
 * pagination to page 1 by construction (there is no `page` field). When
 * `categories` is provided a category selector is rendered (for `/products`);
 * category pages keep the category in the URL path and intentionally render no
 * selector, so submitting other filters can never discard the current
 * category.
 */
export function FilterForm({
  action,
  values,
  categories,
  showFeatured = false,
}: {
  action: string;
  values: FilterValues;
  categories?: { id: string; name: string; slug: string }[];
  showFeatured?: boolean;
}) {
  return (
    <form
      action={action}
      method="get"
      aria-label="Filter products"
      className="flex flex-wrap items-end gap-3"
    >
      {values.q !== undefined && (
        <input type="hidden" name="q" value={values.q} />
      )}
      {categories && (
        <div className="flex flex-col gap-1">
          <label htmlFor="filter-category" className="text-sm font-medium">
            Category
          </label>
          <select
            id="filter-category"
            name="categorySlug"
            defaultValue={values.categorySlug ?? ""}
            className="rounded-md border bg-background px-3 py-2 text-sm"
          >
            <option value="">All categories</option>
            {categories.map((category) => (
              <option key={category.id} value={category.slug}>
                {category.name}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="flex flex-col gap-1">
        <label htmlFor="filter-min-price" className="text-sm font-medium">
          Min price
        </label>
        <input
          id="filter-min-price"
          name="minPrice"
          type="number"
          inputMode="decimal"
          min="0"
          step="0.01"
          defaultValue={values.minPrice}
          placeholder="0"
          className="w-28 rounded-md border bg-background px-3 py-2 text-sm"
        />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor="filter-max-price" className="text-sm font-medium">
          Max price
        </label>
        <input
          id="filter-max-price"
          name="maxPrice"
          type="number"
          inputMode="decimal"
          min="0"
          step="0.01"
          defaultValue={values.maxPrice}
          placeholder="0"
          className="w-28 rounded-md border bg-background px-3 py-2 text-sm"
        />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor="filter-stock" className="text-sm font-medium">
          Availability
        </label>
        <select
          id="filter-stock"
          name="inStock"
          defaultValue={values.inStock ?? ""}
          className="rounded-md border bg-background px-3 py-2 text-sm"
        >
          <option value="">Any</option>
          <option value="true">In stock</option>
          <option value="false">Out of stock</option>
        </select>
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor="filter-sort" className="text-sm font-medium">
          Sort
        </label>
        <select
          id="filter-sort"
          name="sort"
          defaultValue={values.sort ?? ""}
          className="rounded-md border bg-background px-3 py-2 text-sm"
        >
          <option value="">
            {values.q
              ? "Default (relevance)"
              : showFeatured
                ? "Default (featured)"
                : "Default"}
          </option>
          {showFeatured && <option value="featured">Featured</option>}
          <option value="newest">Newest</option>
          <option value="price-asc">Price: Low to high</option>
          <option value="price-desc">Price: High to low</option>
          <option value="relevance">Relevance</option>
        </select>
      </div>
      <button
        type="submit"
        className="rounded-md border px-4 py-2 text-sm transition-colors hover:bg-muted"
      >
        Apply filters
      </button>
    </form>
  );
}
