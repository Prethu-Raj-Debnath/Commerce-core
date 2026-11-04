import { describe, expect, it } from "vitest";

import {
  buildDemoProduct,
  selectDemoProducts,
  slugify,
  toMinorUnits,
  type DummyProduct,
} from "../../../scripts/demo-catalog";

function makeProduct(overrides: Partial<DummyProduct> = {}): DummyProduct {
  return {
    id: 1,
    title: "Test Product",
    description: "A product used by the demo seed.",
    category: "beauty",
    price: 19.99,
    stock: 9,
    images: [],
    thumbnail: "https://cdn.example.com/1.png",
    ...overrides,
  };
}

describe("toMinorUnits", () => {
  it("converts dollars to integer minor units", () => {
    expect(toMinorUnits(19.99)).toBe(1999);
    expect(toMinorUnits(0)).toBe(0);
    expect(toMinorUnits(12.345)).toBe(1235);
  });

  it("rounds away binary floating point artifacts", () => {
    expect(toMinorUnits(0.1 + 0.2)).toBe(30);
    expect(toMinorUnits(4.35)).toBe(435);
  });

  it("clamps negative prices to zero", () => {
    expect(toMinorUnits(-5)).toBe(0);
    expect(toMinorUnits(-0.01)).toBe(0);
  });
});

describe("slugify", () => {
  it("lowercases and hyphenates words", () => {
    expect(slugify("Hello, World!")).toBe("hello-world");
  });

  it("collapses repeated separators and trims the ends", () => {
    expect(slugify("  Multiple --- spaces___here  ")).toBe(
      "multiple-spaces-here",
    );
  });

  it("folds diacritics to ascii and strips non-ascii characters", () => {
    expect(slugify("Café Déjà Vu")).toBe("cafe-deja-vu");
    expect(slugify("München 東京")).toBe("munchen");
  });

  it("truncates to 80 characters without a trailing hyphen", () => {
    const long = slugify("a".repeat(100));
    expect(long).toHaveLength(80);
    expect(long).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

    const cut = slugify(`${"a".repeat(79)} b`);
    expect(cut).toHaveLength(79);
    expect(cut.endsWith("-")).toBe(false);
  });

  it("returns an empty string when no ascii alphanumerics remain", () => {
    expect(slugify("!!!")).toBe("");
    expect(slugify("東京")).toBe("");
  });
});

describe("buildDemoProduct", () => {
  it("maps the fields and one stable variant for a non-sized product", () => {
    const demo = buildDemoProduct(
      makeProduct({
        id: 7,
        title: "Essence Mascara",
        category: "beauty",
        price: 19.99,
        stock: 9,
        sku: "SOURCE-SKU",
      }),
      1,
    );

    expect(demo.name).toBe("Essence Mascara");
    expect(demo.slug).toBe("essence-mascara");
    expect(demo.description).toBe("A product used by the demo seed.");
    expect(demo.categorySlug).toBe("beauty");
    expect(demo.categoryName).toBe("Beauty");
    expect(demo.optionName).toBeNull();
    expect(demo.variants).toEqual([
      {
        sku: "DEMO-7",
        price: 1999,
        quantity: 9,
        optionValue: null,
      },
    ]);
  });

  it("uses S/M/L with the price steps for indices 0, 3 and 6", () => {
    for (const index of [0, 3, 6]) {
      const demo = buildDemoProduct(
        makeProduct({ id: 42, price: 10, stock: 9 }),
        index,
      );

      expect(demo.optionName).toBe("Size");
      expect(demo.variants.map((variant) => variant.optionValue)).toEqual([
        "S",
        "M",
        "L",
      ]);
      expect(demo.variants.map((variant) => variant.sku)).toEqual([
        "DEMO-42-S",
        "DEMO-42-M",
        "DEMO-42-L",
      ]);
      expect(demo.variants.map((variant) => variant.price)).toEqual([
        1000, 1200, 1400,
      ]);
    }
  });

  it("splits stock evenly and conserves the source stock", () => {
    for (const stock of [3, 4, 5, 6, 7, 8, 10, 11]) {
      const demo = buildDemoProduct(makeProduct({ stock }), 0);
      const quantities = demo.variants.map((variant) => variant.quantity);

      expect(quantities.reduce((sum, value) => sum + value, 0)).toBe(stock);
      expect(Math.min(...quantities)).toBeGreaterThanOrEqual(1);
      expect(Math.max(...quantities) - Math.min(...quantities)).toBeLessThanOrEqual(
        1,
      );
    }
  });

  it("defines the split when stock is below three", () => {
    const cases: [number, number[]][] = [
      [2, [1, 1, 0]],
      [1, [1, 0, 0]],
      [0, [0, 0, 0]],
    ];

    for (const [stock, expected] of cases) {
      const demo = buildDemoProduct(makeProduct({ stock }), 3);
      expect(demo.variants.map((variant) => variant.quantity)).toEqual(expected);
      expect(
        demo.variants.reduce((sum, variant) => sum + variant.quantity, 0),
      ).toBe(stock);
    }
  });

  it("clamps a non-sized variant's stock to zero", () => {
    const demo = buildDemoProduct(makeProduct({ stock: -4 }), 1);
    expect(demo.variants[0]?.quantity).toBe(0);
  });

  it("limits images to three, drops non-https and deduplicates", () => {
    const demo = buildDemoProduct(
      makeProduct({
        thumbnail: "https://cdn.example.com/a.png",
        images: [
          "https://cdn.example.com/a.png",
          "http://cdn.example.com/b.png",
          "https://cdn.example.com/c.png",
          "https://cdn.example.com/d.png",
          "https://cdn.example.com/e.png",
        ],
      }),
      1,
    );

    expect(demo.imageUrls).toEqual([
      "https://cdn.example.com/a.png",
      "https://cdn.example.com/c.png",
      "https://cdn.example.com/d.png",
    ]);
  });

  it("returns no image URLs when no valid image exists", () => {
    const demo = buildDemoProduct(
      makeProduct({
        thumbnail: "http://cdn.example.com/a.png",
        images: ["ftp://cdn.example.com/b.png", "not-a-url"],
      }),
      1,
    );

    expect(demo.imageUrls).toEqual([]);
  });

  it("falls back to a stable slug when the title has no ascii characters", () => {
    const demo = buildDemoProduct(makeProduct({ id: 5, title: "!!!" }), 1);
    expect(demo.slug).toBe("demo-5");
  });
});

describe("selectDemoProducts", () => {
  const all: DummyProduct[] = [
    makeProduct({ id: 1, category: "a" }),
    makeProduct({ id: 2, category: "a" }),
    makeProduct({ id: 3, category: "a" }),
    makeProduct({ id: 4, category: "a" }),
    makeProduct({ id: 5, category: "b" }),
    makeProduct({ id: 6, category: "b" }),
    makeProduct({ id: 7, category: "b" }),
    makeProduct({ id: 8, category: "c" }),
    makeProduct({ id: 9, category: "c" }),
  ];

  it("keeps the first per category in input order and respects both caps", () => {
    const selected = selectDemoProducts(all, 2, 5);
    expect(selected.map((product) => product.id)).toEqual([1, 2, 5, 6, 8]);
  });

  it("stops at the total cap", () => {
    // Category "a" is already at its per-category cap after ids 1-3, so the
    // fourth (and final) slot goes to the next eligible product, id 5.
    const selected = selectDemoProducts(all, 3, 4);
    expect(selected.map((product) => product.id)).toEqual([1, 2, 3, 5]);
  });

  it("is deterministic for the same input", () => {
    expect(selectDemoProducts(all, 2, 4)).toEqual(
      selectDemoProducts(all, 2, 4),
    );
  });

  it("returns nothing for non-positive caps", () => {
    expect(selectDemoProducts(all, 0, 10)).toEqual([]);
    expect(selectDemoProducts(all, 2, 0)).toEqual([]);
  });
});
