import { describe, expect, it } from "vitest";

import {
  filterLinkParams,
  hasActiveFilters,
  resolveFilters,
} from "@/components/storefront/filters";
import {
  STOREFRONT_SORT_OPTIONS,
  storefrontListQuerySchema,
  storefrontSortSchema,
} from "@/modules/catalog/validation";

describe("storefrontSortSchema and STOREFRONT_SORT_OPTIONS", () => {
  it("defines the exact whitelist enum options", () => {
    expect(STOREFRONT_SORT_OPTIONS).toEqual([
      "featured",
      "newest",
      "price-asc",
      "price-desc",
      "relevance",
    ]);
  });

  it("accepts each whitelist enum value", () => {
    for (const option of STOREFRONT_SORT_OPTIONS) {
      const parsed = storefrontSortSchema.safeParse(option);
      expect(parsed.success).toBe(true);
      if (parsed.success) {
        expect(parsed.data).toBe(option);
      }
    }
  });

  it("rejects invalid, unknown, or case-mismatched sort values", () => {
    const invalidValues = [
      "oldest",
      "price",
      "price_asc",
      "price_desc",
      "NEWEST",
      "price-ascending",
      "random",
      "",
    ];

    for (const val of invalidValues) {
      expect(storefrontSortSchema.safeParse(val).success).toBe(false);
    }
  });

  it("integrates into storefrontListQuerySchema as optional", () => {
    const withoutSort = storefrontListQuerySchema.safeParse({});
    expect(withoutSort.success).toBe(true);
    if (withoutSort.success) {
      expect(withoutSort.data.sort).toBeUndefined();
    }

    const withSort = storefrontListQuerySchema.safeParse({ sort: "price-asc" });
    expect(withSort.success).toBe(true);
    if (withSort.success) {
      expect(withSort.data.sort).toBe("price-asc");
    }

    const withInvalidSort = storefrontListQuerySchema.safeParse({
      sort: "not-a-sort",
    });
    expect(withInvalidSort.success).toBe(false);
  });
});

describe("resolveFilters sort URL handling", () => {
  it("parses valid sort values into values and service filters", () => {
    for (const option of STOREFRONT_SORT_OPTIONS) {
      const resolved = resolveFilters({ sort: option });
      expect(resolved.ignored).toBe(false);
      expect(resolved.values.sort).toBe(option);
      expect(resolved.service.sort).toBe(option);
    }
  });

  it("treats empty and whitespace-only sort parameters as absent without setting ignored", () => {
    for (const emptyVal of ["", "   ", "\t"]) {
      const resolved = resolveFilters({ sort: emptyVal });
      expect(resolved.ignored).toBe(false);
      expect(resolved.values.sort).toBeUndefined();
      expect(resolved.service.sort).toBeUndefined();
    }
  });

  it("drops invalid sort strings and flags ignored", () => {
    const resolved = resolveFilters({ sort: "invalid-sort" });
    expect(resolved.ignored).toBe(true);
    expect(resolved.values.sort).toBeUndefined();
    expect(resolved.service.sort).toBeUndefined();
  });

  it("drops duplicated sort parameters (array) and flags ignored", () => {
    const resolved = resolveFilters({ sort: ["newest", "price-asc"] });
    expect(resolved.ignored).toBe(true);
    expect(resolved.values.sort).toBeUndefined();
    expect(resolved.service.sort).toBeUndefined();
  });

  it("applies valid filters while dropping an invalid sort parameter", () => {
    const resolved = resolveFilters({
      minPrice: "25.00",
      inStock: "true",
      sort: "bogus",
    });
    expect(resolved.ignored).toBe(true);
    expect(resolved.values.sort).toBeUndefined();
    expect(resolved.service.sort).toBeUndefined();
    expect(resolved.values.minPrice).toBe("25.00");
    expect(resolved.service.minPrice).toBe(2500);
    expect(resolved.values.inStock).toBe("true");
    expect(resolved.service.inStock).toBe("true");
  });

  it("applies valid sort while dropping an invalid price parameter", () => {
    const resolved = resolveFilters({
      minPrice: "abc",
      sort: "price-asc",
    });
    expect(resolved.ignored).toBe(true);
    expect(resolved.values.minPrice).toBeUndefined();
    expect(resolved.service.minPrice).toBeUndefined();
    expect(resolved.values.sort).toBe("price-asc");
    expect(resolved.service.sort).toBe("price-asc");
  });
});

describe("hasActiveFilters with sort", () => {
  it("treats any defined sort as an active filter", () => {
    expect(hasActiveFilters({ sort: "newest" })).toBe(true);
    expect(hasActiveFilters({ sort: "price-asc" })).toBe(true);
    expect(hasActiveFilters({ sort: "price-desc" })).toBe(true);
    expect(hasActiveFilters({ sort: "relevance" })).toBe(true);
  });

  it("returns false when values object is empty", () => {
    expect(hasActiveFilters({})).toBe(false);
  });
});

describe("filterLinkParams with sort", () => {
  it("includes sort when present in FilterValues", () => {
    expect(filterLinkParams({ sort: "price-desc" })).toEqual({
      sort: "price-desc",
    });
    expect(
      filterLinkParams({ sort: "price-asc", minPrice: "10.00" }),
    ).toEqual({
      sort: "price-asc",
      minPrice: "10.00",
    });
  });

  it("omits sort when not present in FilterValues", () => {
    expect(filterLinkParams({ minPrice: "10.00" })).toEqual({
      minPrice: "10.00",
    });
    expect(filterLinkParams({})).toEqual({});
  });
});
