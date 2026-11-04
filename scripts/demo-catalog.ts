/**
 * Demo catalog mapping (pure).
 *
 * Turns a DummyJSON product into the shape the catalog seed needs. No network
 * and no database access live here, so every rule below is unit-testable
 * without credentials or a running Postgres instance.
 */

const MAX_SLUG_LENGTH = 80;
const MAX_IMAGE_URLS = 3;
const SIZE_STEP_MINOR_UNITS = 200;
const SIZED_INDICES = new Set([0, 3, 6]);

export type DummyProduct = {
  id: number;
  title: string;
  description: string;
  category: string;
  price: number;
  stock: number;
  sku?: string;
  images: string[];
  thumbnail: string;
};

export type DemoVariant = {
  sku: string;
  price: number;
  quantity: number;
  optionValue: string | null;
};

export type DemoProduct = {
  name: string;
  slug: string;
  description: string;
  categorySlug: string;
  categoryName: string;
  imageUrls: string[];
  variants: DemoVariant[];
  optionName: string | null;
};

/**
 * Dollars → integer minor units (DEC-020). Negative prices clamp to 0; the
 * catalog schema has a `price >= 0` CHECK as a backstop, but a seed should
 * never hand it a negative value in the first place.
 */
export function toMinorUnits(price: number): number {
  const minorUnits = Math.round(price * 100);
  return minorUnits < 0 ? 0 : minorUnits;
}

/**
 * Lowercase, ASCII, hyphen-separated slug. Diacritics are folded to their
 * ASCII base where one exists (`café` → `cafe`); everything else outside
 * `[a-z0-9]` becomes a separator. Returns an empty string when the input has
 * no usable ASCII alphanumerics — callers decide the fallback.
 *
 * Fits the catalog slug rule: `^[a-z0-9]+(?:-[a-z0-9]+)*$`.
 */
export function slugify(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX_SLUG_LENGTH)
    .replace(/-+$/g, "");
}

function isHttpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

function collectImageUrls(source: DummyProduct): string[] {
  const urls: string[] = [];

  for (const candidate of [source.thumbnail, ...source.images]) {
    if (urls.length >= MAX_IMAGE_URLS) {
      break;
    }
    if (!isHttpsUrl(candidate) || urls.includes(candidate)) {
      continue;
    }
    urls.push(candidate);
  }

  return urls;
}

function categoryNameFromSlug(slug: string): string {
  return slug
    .split("-")
    .filter((part) => part.length > 0)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

/**
 * Split stock across three sizes as evenly as possible.
 *
 * With at least three units each size gets >= 1. With fewer than three, there
 * is no split that both sums to the source stock and gives every size one
 * unit, so existing units go to the earliest sizes (`2` → `[1, 1, 0]`,
 * `1` → `[1, 0, 0]`, `0` → `[0, 0, 0]`).
 */
function splitStock(stock: number): [number, number, number] {
  const total = Math.max(0, Math.trunc(stock));

  if (total >= 3) {
    const base = Math.floor(total / 3);
    const remainder = total % 3;
    return [
      base + (remainder > 0 ? 1 : 0),
      base + (remainder > 1 ? 1 : 0),
      base,
    ];
  }

  return [total >= 1 ? 1 : 0, total >= 2 ? 1 : 0, 0];
}

/**
 * Map one DummyJSON product into a seed definition for its position in the
 * selected list.
 *
 * Products at indices 0, 3 and 6 become sized products with an "Size" option
 * and S/M/L variants. Every other product gets a single variant and no option.
 * SKUs are derived only from the source id (and size), so they are stable
 * across runs and unique across products.
 */
export function buildDemoProduct(
  source: DummyProduct,
  index: number,
): DemoProduct {
  const slug = slugify(source.title) || `demo-${source.id}`;
  const categorySlug = slugify(source.category) || "uncategorized";
  const basePrice = toMinorUnits(source.price);

  let variants: DemoVariant[];
  let optionName: string | null = null;

  if (SIZED_INDICES.has(index)) {
    const [small, medium, large] = splitStock(source.stock);
    optionName = "Size";
    variants = [
      {
        sku: `DEMO-${source.id}-S`,
        price: basePrice,
        quantity: small,
        optionValue: "S",
      },
      {
        sku: `DEMO-${source.id}-M`,
        price: basePrice + SIZE_STEP_MINOR_UNITS,
        quantity: medium,
        optionValue: "M",
      },
      {
        sku: `DEMO-${source.id}-L`,
        price: basePrice + SIZE_STEP_MINOR_UNITS * 2,
        quantity: large,
        optionValue: "L",
      },
    ];
  } else {
    variants = [
      {
        sku: `DEMO-${source.id}`,
        price: basePrice,
        quantity: Math.max(0, Math.trunc(source.stock)),
        optionValue: null,
      },
    ];
  }

  return {
    name: source.title,
    slug,
    description: source.description,
    categorySlug,
    categoryName: categoryNameFromSlug(categorySlug),
    imageUrls: collectImageUrls(source),
    variants,
    optionName,
  };
}

/**
 * Deterministic selection: walk the input once, keep the first
 * `perCategory` products of each category, and stop once `maxTotal` products
 * are selected. Input order is preserved exactly.
 */
export function selectDemoProducts(
  all: DummyProduct[],
  perCategory: number,
  maxTotal: number,
): DummyProduct[] {
  const selected: DummyProduct[] = [];
  const takenPerCategory = new Map<string, number>();

  if (perCategory <= 0 || maxTotal <= 0) {
    return selected;
  }

  for (const product of all) {
    if (selected.length >= maxTotal) {
      break;
    }

    const taken = takenPerCategory.get(product.category) ?? 0;
    if (taken >= perCategory) {
      continue;
    }

    takenPerCategory.set(product.category, taken + 1);
    selected.push(product);
  }

  return selected;
}
