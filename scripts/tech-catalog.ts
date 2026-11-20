/**
 * Tech-store catalog definition and pure helpers.
 *
 * No database, filesystem, or network calls live here so all catalog
 * invariants can be unit-tested in isolation.
 */
import { toMinorUnits } from "./demo-catalog";

export const MAX_SKU_LENGTH = 120;
export const DEFAULT_LOW_STOCK_THRESHOLD = 5;

const ALLOWED_IMAGE_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp"]);

export type TechCategoryDefinition = {
  name: string;
  slug: string;
};

export type TechOptionDefinition = {
  name: string;
  values: readonly string[];
};

export type TechVariantDefinition = {
  sku: string;
  /** Integer minor units (cents, USD). */
  price: number;
  stock: number;
  /** Ordered 1:1 with the parent product's `options` array. */
  optionValues: readonly string[];
};

export type TechProductDefinition = {
  slug: string;
  name: string;
  categorySlug: string;
  description: string;
  options: readonly TechOptionDefinition[];
  variants: readonly TechVariantDefinition[];
};

export type TechCollectionDefinition = {
  name: string;
  slug: string;
  description: string;
  productSlugs: readonly string[];
};

export type TechHomepageDefinition = {
  heading: string;
  subheading: string;
  ctaLabel: string;
  ctaHref: string;
  featuredCollectionSlugs: readonly string[];
};

/**
 * Build a stable, uppercase, hyphen-separated SKU from a product slug and its
 * ordered option values. Truncates cleanly to `MAX_SKU_LENGTH`.
 */
export function buildSku(
  slug: string,
  optionValues: readonly string[],
): string {
  const parts = [slug, ...optionValues]
    .map((part) =>
      part
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, "-")
        .replace(/^-+|-+$/g, ""),
    )
    .filter((part) => part.length > 0);

  return parts.join("-").slice(0, MAX_SKU_LENGTH).replace(/-+$/g, "");
}

/**
 * Alt text for a product image at 1-based position `order`.
 */
export function altTextFor(productName: string, order: number): string {
  return order <= 1 ? productName : `${productName} - view ${order}`;
}

/**
 * Returns true if `filename` has a supported seed image extension
 * (jpg, jpeg, png, webp — case-insensitive).
 */
export function isImageFile(filename: string): boolean {
  const dot = filename.lastIndexOf(".");
  if (dot <= 0) {
    return false;
  }
  const ext = filename.slice(dot).toLowerCase();
  return ALLOWED_IMAGE_EXTENSIONS.has(ext);
}

/**
 * Filters to supported image files and sorts numerically by leading digits
 * first (e.g. `1.jpg`, `2.png`, `10.webp`), then alphabetically.
 */
export function sortImageFiles(names: readonly string[]): string[] {
  const leadingNumber = (name: string): number | null => {
    const match = /^(\d+)/.exec(name);
    return match ? Number.parseInt(match[1], 10) : null;
  };

  return names.filter(isImageFile).sort((a, b) => {
    const numA = leadingNumber(a);
    const numB = leadingNumber(b);

    if (numA !== null && numB !== null && numA !== numB) {
      return numA - numB;
    }
    if (numA !== null && numB === null) {
      return -1;
    }
    if (numA === null && numB !== null) {
      return 1;
    }
    return a.localeCompare(b, "en");
  });
}

function makeVariant(
  slug: string,
  optionValues: readonly string[],
  dollars: number,
  stock: number,
): TechVariantDefinition {
  return {
    sku: buildSku(slug, optionValues),
    price: toMinorUnits(dollars),
    stock,
    optionValues,
  };
}

function makeMatrixVariants(
  slug: string,
  primary: ReadonlyArray<{ value: string; dollars: number }>,
  secondary: readonly string[],
  defaultStock: number,
  stockOverrides: Readonly<Record<string, number>> = {},
): TechVariantDefinition[] {
  const result: TechVariantDefinition[] = [];
  for (const p of primary) {
    for (const s of secondary) {
      const key = `${p.value}|${s}`;
      const stock = stockOverrides[key] ?? defaultStock;
      result.push(makeVariant(slug, [p.value, s], p.dollars, stock));
    }
  }
  return result;
}

export const TECH_CATEGORIES: readonly TechCategoryDefinition[] = [
  { name: "Laptops", slug: "laptops" },
  { name: "Phones", slug: "phones" },
  { name: "Tablets", slug: "tablets" },
  { name: "Wearables", slug: "wearables" },
  { name: "TVs", slug: "tvs" },
  { name: "AI Robots", slug: "ai-robots" },
];

export const TECH_PRODUCTS: readonly TechProductDefinition[] = [
  // Laptops
  {
    slug: "novabook-air-13",
    name: "NovaBook Air 13",
    categorySlug: "laptops",
    description:
      "An ultralight 13-inch aluminum laptop designed for everyday productivity and travel. Features a crisp high-resolution display, silent fanless cooling, and all-day battery life in a slim profile.",
    options: [
      { name: "Configuration", values: ["8GB / 256GB", "16GB / 512GB"] },
    ],
    variants: [
      makeVariant("novabook-air-13", ["8GB / 256GB"], 899, 25),
      makeVariant("novabook-air-13", ["16GB / 512GB"], 1099, 18),
    ],
  },
  {
    slug: "novabook-pro-14",
    name: "NovaBook Pro 14",
    categorySlug: "laptops",
    description:
      "A 14-inch workstation laptop built for software development, photo editing, and demanding creative workflows. Combines a high-contrast display, precision backlit keyboard, and fast solid-state storage in a rigid metal chassis.",
    options: [
      {
        name: "Configuration",
        values: ["16GB / 512GB", "32GB / 1TB", "64GB / 2TB"],
      },
      { name: "Colour", values: ["Space Grey", "Silver"] },
    ],
    variants: makeMatrixVariants(
      "novabook-pro-14",
      [
        { value: "16GB / 512GB", dollars: 1599 },
        { value: "32GB / 1TB", dollars: 1999 },
        { value: "64GB / 2TB", dollars: 2599 },
      ],
      ["Space Grey", "Silver"],
      10,
      { "64GB / 2TB|Silver": 2 },
    ),
  },
  {
    slug: "aero-gaming-16",
    name: "Aero Gaming 16",
    categorySlug: "laptops",
    description:
      "A 16-inch performance laptop engineered for modern games and 3D rendering. Equipped with a high-refresh-rate screen, dual-fan thermal architecture, and a customizable backlit keyboard.",
    options: [
      {
        name: "Configuration",
        values: ["RTX 4060 / 16GB / 1TB", "RTX 4070 / 32GB / 2TB"],
      },
    ],
    variants: [
      makeVariant("aero-gaming-16", ["RTX 4060 / 16GB / 1TB"], 1499, 12),
      makeVariant("aero-gaming-16", ["RTX 4070 / 32GB / 2TB"], 1999, 8),
    ],
  },
  {
    slug: "zen-flex-2-in-1",
    name: "Zen Flex 2-in-1",
    categorySlug: "laptops",
    description:
      "A versatile convertible laptop with a 360-degree hinge that transitions smoothly between laptop, tent, and tablet modes. Includes a responsive touchscreen ideal for note-taking, sketching, and presentations.",
    options: [{ name: "Colour", values: ["Silver", "Graphite"] }],
    variants: [
      makeVariant("zen-flex-2-in-1", ["Silver"], 1199, 15),
      makeVariant("zen-flex-2-in-1", ["Graphite"], 1199, 15),
    ],
  },

  // Phones
  {
    slug: "lumen-x1",
    name: "Lumen X1",
    categorySlug: "phones",
    description:
      "A flagship smartphone featuring a bright edge-to-edge display and a triple-lens camera system for sharp low-light photography. Built with a durable metal frame, fast wired and wireless charging, and water resistance.",
    options: [
      { name: "Storage", values: ["128GB", "256GB", "512GB"] },
      { name: "Colour", values: ["Midnight Black", "Titanium Silver"] },
    ],
    variants: makeMatrixVariants(
      "lumen-x1",
      [
        { value: "128GB", dollars: 799 },
        { value: "256GB", dollars: 899 },
        { value: "512GB", dollars: 1049 },
      ],
      ["Midnight Black", "Titanium Silver"],
      20,
      { "512GB|Titanium Silver": 0 },
    ),
  },
  {
    slug: "lumen-lite",
    name: "Lumen Lite",
    categorySlug: "phones",
    description:
      "A streamlined everyday smartphone balancing dependable performance with a lightweight feel. Offers a smooth display, a reliable dual-camera array, and a battery designed to last through busy days.",
    options: [{ name: "Colour", values: ["Black", "Ocean Blue", "Mint"] }],
    variants: [
      makeVariant("lumen-lite", ["Black"], 349, 30),
      makeVariant("lumen-lite", ["Ocean Blue"], 349, 30),
      makeVariant("lumen-lite", ["Mint"], 349, 30),
    ],
  },
  {
    slug: "lumen-fold-z",
    name: "Lumen Fold Z",
    categorySlug: "phones",
    description:
      "A pocket-sized foldable smartphone that opens into a spacious multitasking canvas. Engineered with a precision hinge for smooth split-screen workflows, media viewing, and hands-free video calls.",
    options: [{ name: "Storage", values: ["256GB", "512GB"] }],
    variants: [
      makeVariant("lumen-fold-z", ["256GB"], 1799, 6),
      makeVariant("lumen-fold-z", ["512GB"], 1999, 3),
    ],
  },

  // Tablets
  {
    slug: "slate-pro-11",
    name: "Slate Pro 11",
    categorySlug: "tablets",
    description:
      "An 11-inch creative tablet with low-latency stylus support for illustration, document markup, and video editing. Pairs a color-accurate display with quad speakers in a thin aluminum body.",
    options: [
      { name: "Storage", values: ["128GB", "256GB", "512GB"] },
      { name: "Colour", values: ["Space Grey", "Silver"] },
    ],
    variants: makeMatrixVariants(
      "slate-pro-11",
      [
        { value: "128GB", dollars: 799 },
        { value: "256GB", dollars: 899 },
        { value: "512GB", dollars: 1099 },
      ],
      ["Space Grey", "Silver"],
      14,
    ),
  },
  {
    slug: "slate-mini",
    name: "Slate Mini",
    categorySlug: "tablets",
    description:
      "A compact 8-inch tablet crafted for one-handed reading, commuting, and quick notes on the go. Packs a sharp display and fast wireless connectivity into a bag-friendly form factor.",
    options: [{ name: "Storage", values: ["64GB", "256GB"] }],
    variants: [
      makeVariant("slate-mini", ["64GB"], 499, 20),
      makeVariant("slate-mini", ["256GB"], 649, 12),
    ],
  },

  // Wearables
  {
    slug: "pulse-watch-s",
    name: "Pulse Watch S",
    categorySlug: "wearables",
    description:
      "A round-face smartwatch with a brushed metal case and an always-on display. Tracks heart rate, sleep stages, and daily workouts while keeping notifications easy to glance at.",
    options: [{ name: "Size", values: ["41mm", "45mm"] }],
    variants: [
      makeVariant("pulse-watch-s", ["41mm"], 349, 22),
      makeVariant("pulse-watch-s", ["45mm"], 379, 18),
    ],
  },
  {
    slug: "pulse-ultra",
    name: "Pulse Ultra",
    categorySlug: "wearables",
    description:
      "A rugged outdoor smartwatch built with a reinforced case, dual-frequency GPS, and extended multi-day battery life. Designed for trail running, hiking, and open-water swimming with a high-brightness screen.",
    options: [
      {
        name: "Band",
        values: ["Orange Trail", "Black Ocean", "Green Alpine"],
      },
    ],
    variants: [
      makeVariant("pulse-ultra", ["Orange Trail"], 799, 9),
      makeVariant("pulse-ultra", ["Black Ocean"], 799, 9),
      makeVariant("pulse-ultra", ["Green Alpine"], 799, 3),
    ],
  },
  {
    slug: "fitband-8",
    name: "FitBand 8",
    categorySlug: "wearables",
    description:
      "A slim, featherweight fitness band that monitors steps, heart rate, and sleep without bulk on your wrist. Water-resistant and easy to charge, with a clear vertical screen for quick stats.",
    options: [{ name: "Colour", values: ["Black", "Pink"] }],
    variants: [
      makeVariant("fitband-8", ["Black"], 59, 60),
      makeVariant("fitband-8", ["Pink"], 59, 60),
    ],
  },
  {
    slug: "pulse-buds",
    name: "Pulse Buds",
    categorySlug: "wearables",
    description:
      "Compact wireless earbuds with active noise cancellation and a pocketable charging case. Tuned for balanced vocals and bass, with intuitive touch controls for music and calls.",
    options: [{ name: "Colour", values: ["White", "Black", "Blue"] }],
    variants: [
      makeVariant("pulse-buds", ["White"], 149, 40),
      makeVariant("pulse-buds", ["Black"], 149, 40),
      makeVariant("pulse-buds", ["Blue"], 149, 40),
    ],
  },

  // TVs
  {
    slug: "vision-4k-qled",
    name: "Vision 4K QLED",
    categorySlug: "tvs",
    description:
      "A vibrant 4K quantum-dot smart TV delivering vivid color and bright highlights for sunlit living rooms. Features slim bezels, built-in streaming apps, and low-latency game mode.",
    options: [
      { name: "Screen size", values: ["43 inch", "55 inch", "65 inch"] },
    ],
    variants: [
      makeVariant("vision-4k-qled", ["43 inch"], 449, 10),
      makeVariant("vision-4k-qled", ["55 inch"], 649, 8),
      makeVariant("vision-4k-qled", ["65 inch"], 899, 5),
    ],
  },
  {
    slug: "vision-oled-evo",
    name: "Vision OLED Evo",
    categorySlug: "tvs",
    description:
      "An ultra-thin self-lit OLED television engineered for deep blacks, infinite contrast, and cinema-grade color accuracy. Sits on a minimalist stand and supports smooth 120Hz motion for movies and sports.",
    options: [
      { name: "Screen size", values: ["55 inch", "65 inch", "77 inch"] },
    ],
    variants: [
      makeVariant("vision-oled-evo", ["55 inch"], 1299, 6),
      makeVariant("vision-oled-evo", ["65 inch"], 1799, 4),
      makeVariant("vision-oled-evo", ["77 inch"], 2799, 2),
    ],
  },
  {
    slug: "vision-mini-led",
    name: "Vision Mini-LED",
    categorySlug: "tvs",
    description:
      "A precision-backlit Mini-LED smart TV offering high peak brightness and tightly controlled local dimming zones. Delivers crisp detail across bright landscapes and dark scenes alike.",
    options: [{ name: "Screen size", values: ["50 inch", "65 inch"] }],
    variants: [
      makeVariant("vision-mini-led", ["50 inch"], 599, 9),
      makeVariant("vision-mini-led", ["65 inch"], 899, 6),
    ],
  },

  // AI Robots
  {
    slug: "bolt-buddy",
    name: "Bolt Buddy",
    categorySlug: "ai-robots",
    description:
      "A compact desk companion robot with expressive animated display eyes and responsive voice interaction. Helps with timers, reminders, and playful ambient animations while docked on your desk.",
    options: [
      {
        name: "Colour",
        values: ["Cloud White", "Sunset Orange", "Sky Blue"],
      },
    ],
    variants: [
      makeVariant("bolt-buddy", ["Cloud White"], 449, 25),
      makeVariant("bolt-buddy", ["Sunset Orange"], 449, 25),
      makeVariant("bolt-buddy", ["Sky Blue"], 449, 25),
    ],
  },
  {
    slug: "pixel-pup",
    name: "Pixel Pup",
    categorySlug: "ai-robots",
    description:
      "An interactive quadruped robot dog that navigates rooms autonomously, responds to touch and voice cues, and returns to its charging pad automatically. Designed for families, hobbyists, and interactive learning.",
    options: [{ name: "Edition", values: ["Standard", "Pro"] }],
    variants: [
      makeVariant("pixel-pup", ["Standard"], 1299, 10),
      makeVariant("pixel-pup", ["Pro"], 1899, 5),
    ],
  },
  {
    slug: "home-helper-h1",
    name: "Home Helper H1",
    categorySlug: "ai-robots",
    description:
      "A friendly domestic assistant robot designed to carry everyday items on its tray and assist with light household routines. Navigates around furniture smoothly using onboard depth sensors and quiet wheels.",
    options: [{ name: "Edition", values: ["Standard", "Plus"] }],
    variants: [
      makeVariant("home-helper-h1", ["Standard"], 2499, 4),
      makeVariant("home-helper-h1", ["Plus"], 3299, 2),
    ],
  },
];

export const TECH_COLLECTIONS: readonly TechCollectionDefinition[] = [
  {
    name: "New Arrivals",
    slug: "new-arrivals",
    description:
      "Our latest laptops, smartphones, tablets, wearables, displays, and AI companions.",
    productSlugs: [
      "novabook-pro-14",
      "lumen-x1",
      "slate-pro-11",
      "pulse-ultra",
      "vision-oled-evo",
      "bolt-buddy",
      "pixel-pup",
      "aero-gaming-16",
    ],
  },
  {
    name: "Smart Home & AI",
    slug: "smart-home-and-ai",
    description:
      "Next-generation displays and intelligent companion robots for the modern home.",
    productSlugs: [
      "vision-4k-qled",
      "vision-oled-evo",
      "vision-mini-led",
      "bolt-buddy",
      "pixel-pup",
      "home-helper-h1",
    ],
  },
];

export const TECH_HOMEPAGE: TechHomepageDefinition = {
  heading: "Next-gen tech, delivered",
  subheading:
    "Laptops, phones, smart TVs and the cutest AI robots you have ever met.",
  ctaLabel: "Shop all",
  ctaHref: "/products",
  featuredCollectionSlugs: ["new-arrivals", "smart-home-and-ai"],
};
