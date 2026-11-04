/**
 * Demo catalog seed entry point.
 *
 * Fetches DummyJSON products, maps them with `demo-catalog.ts`, and writes
 * them through the existing Catalog and Inventory services only — never with
 * direct SQL. Every product is published through the publish service so
 * DEC-019 is the single completeness gate.
 *
 * Idempotent by product slug: a product whose slug already exists is skipped.
 */
import { z } from "zod";

import { ApiError } from "@/lib/api/errors";
import * as categoryService from "@/modules/catalog/services/category-service";
import * as imageService from "@/modules/catalog/services/image-service";
import * as optionService from "@/modules/catalog/services/option-service";
import * as productService from "@/modules/catalog/services/product-service";
import * as variantService from "@/modules/catalog/services/variant-service";
import * as inventoryService from "@/modules/inventory/service";

import {
  buildDemoProduct,
  selectDemoProducts,
  type DemoProduct,
  type DummyProduct,
} from "./demo-catalog";

const DUMMYJSON_PRODUCTS_URL = "https://dummyjson.com/products?limit=100";
const REQUEST_TIMEOUT_MS = 15_000;
const DEMO_PER_CATEGORY = 3;
const DEMO_MAX_TOTAL = 12;

const dummyProductSchema = z.object({
  id: z.number().int(),
  title: z.string().min(1),
  description: z.string(),
  category: z.string().min(1),
  price: z.number().nonnegative(),
  stock: z.number().int().nonnegative(),
  sku: z.string().optional(),
  images: z.array(z.string()),
  thumbnail: z.string(),
});

const dummyResponseSchema = z.object({
  products: z.array(dummyProductSchema),
});

const MIME_BY_EXTENSION: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  avif: "image/avif",
  gif: "image/gif",
};

type Outcome = "created" | "skipped" | "unpublished" | "failed";

type Counts = Record<Outcome, number>;

/**
 * A failure whose message is safe to print. Arbitrary errors (database,
 * Cloudinary, network internals) may carry connection details, so only this
 * class's messages reach the console at the top level.
 */
class SeedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SeedError";
  }
}

/**
 * Never print connection strings, hosts, keys, or emails. These guards only
 * ever produce fixed messages.
 */
function assertSafeEnvironment(): void {
  if (process.env.NODE_ENV === "production") {
    throw new SeedError(
      "Refusing to run the demo catalog seed with NODE_ENV=production.",
    );
  }

  const activeDatabase = process.env.NEON_DATABASE_URL;
  const testDatabase = process.env.TEST_DATABASE_URL;

  if (
    activeDatabase !== undefined &&
    testDatabase !== undefined &&
    activeDatabase === testDatabase
  ) {
    throw new SeedError(
      "Refusing to run the demo catalog seed against the test database.",
    );
  }
}

async function fetchDemoProducts(): Promise<DummyProduct[]> {
  let response: Response;
  try {
    response = await fetch(DUMMYJSON_PRODUCTS_URL, {
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    throw new SeedError("Demo catalog request failed.");
  }

  if (!response.ok) {
    throw new SeedError(
      `Demo catalog request failed with status ${response.status}.`,
    );
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new SeedError("Demo catalog response was not valid JSON.");
  }

  const parsed = dummyResponseSchema.safeParse(payload);

  if (!parsed.success) {
    throw new SeedError(
      "Demo catalog response did not match the expected shape.",
    );
  }

  return parsed.data.products;
}

function normalizeMimeType(value: string | null): string | null {
  if (value === null) {
    return null;
  }
  const [type] = value.split(";");
  const trimmed = type.trim().toLowerCase();
  return trimmed === "" ? null : trimmed;
}

function mimeTypeFromUrl(url: string): string | null {
  try {
    const pathname = new URL(url).pathname.toLowerCase();
    const extension = pathname.slice(pathname.lastIndexOf(".") + 1);
    return MIME_BY_EXTENSION[extension] ?? null;
  } catch {
    return null;
  }
}

/**
 * The image service writes Cloudinary assets through a buffer upload
 * (`addProductImage`). Download the remote product image here and hand the
 * bytes to that existing path — no application code, remote-pattern or stored
 * non-Cloudinary URL involved.
 */
async function fetchImage(url: string): Promise<imageService.ImageUpload> {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  if (!response.ok) {
    throw new Error(`Image request failed with status ${response.status}.`);
  }

  const data = Buffer.from(await response.arrayBuffer());
  const mimetype =
    normalizeMimeType(response.headers.get("content-type")) ??
    mimeTypeFromUrl(url) ??
    "application/octet-stream";

  return { data, mimetype, size: data.byteLength };
}

async function attachImages(productId: string, demo: DemoProduct): Promise<void> {
  for (const url of demo.imageUrls) {
    try {
      const file = await fetchImage(url);
      await imageService.addProductImage(productId, file, demo.name);
    } catch {
      // A failed image must not abort the run. The publish rules do not
      // require an image, so the product can still be published without it.
      console.info(`image failed: ${demo.slug}`);
    }
  }
}

async function ensureCategories(
  demos: DemoProduct[],
): Promise<Map<string, string>> {
  const categories = await categoryService.listCategories();
  const categoryIds = new Map(
    categories.map((category) => [category.slug, category.id]),
  );

  for (const demo of demos) {
    if (categoryIds.has(demo.categorySlug)) {
      continue;
    }

    const created = await categoryService.createCategory({
      name: demo.categoryName,
      slug: demo.categorySlug,
    });
    categoryIds.set(demo.categorySlug, created.id);
  }

  return categoryIds;
}

async function seedProduct(
  demo: DemoProduct,
  categoryIds: Map<string, string>,
  existingSlugs: Set<string>,
): Promise<Outcome> {
  if (existingSlugs.has(demo.slug)) {
    console.info(`skip ${demo.slug}`);
    return "skipped";
  }

  try {
    const categoryId = categoryIds.get(demo.categorySlug);
    if (categoryId === undefined) {
      throw new Error("The product's category was not prepared.");
    }

    const [baseDefinition] = demo.variants;
    const product = await productService.createProduct({
      name: demo.name,
      slug: demo.slug,
      description: demo.description,
      // DEC-016: the creation flow creates this default variant, so it is
      // reused below as the first variant rather than duplicated.
      defaultVariant: {
        sku: baseDefinition.sku,
        price: baseDefinition.price,
      },
    });
    existingSlugs.add(demo.slug);

    const variants = await variantService.listVariants(product.id);
    const defaultVariant = variants[0];
    if (defaultVariant === undefined) {
      throw new Error("The default variant was not created.");
    }

    const stockByVariant: { variantId: string; quantity: number }[] = [
      { variantId: defaultVariant.id, quantity: baseDefinition.quantity },
    ];

    if (demo.optionName !== null) {
      const option = await optionService.createOption(
        product.id,
        demo.optionName,
      );

      const valueIds = new Map<string, string>();
      for (const definition of demo.variants) {
        if (definition.optionValue === null) {
          continue;
        }
        const value = await optionService.createOptionValue(
          option.id,
          definition.optionValue,
        );
        valueIds.set(definition.optionValue, value.id);
      }

      const baseValueId =
        baseDefinition.optionValue === null
          ? undefined
          : valueIds.get(baseDefinition.optionValue);
      if (baseValueId === undefined) {
        throw new Error("The base variant's option value was not created.");
      }

      await variantService.updateVariant(defaultVariant.id, {
        optionValueIds: [baseValueId],
      });

      for (const definition of demo.variants.slice(1)) {
        const optionValueId =
          definition.optionValue === null
            ? undefined
            : valueIds.get(definition.optionValue);
        if (optionValueId === undefined) {
          throw new Error("A variant's option value was not created.");
        }

        const variant = await variantService.createVariant(product.id, {
          sku: definition.sku,
          price: definition.price,
          optionValueIds: [optionValueId],
        });
        stockByVariant.push({
          variantId: variant.id,
          quantity: definition.quantity,
        });
      }
    }

    for (const entry of stockByVariant) {
      await inventoryService.setQuantity(entry.variantId, entry.quantity);
    }

    await productService.linkCategory(product.id, categoryId);
    await attachImages(product.id, demo);

    try {
      await productService.publishProduct(product.id);
      return "created";
    } catch (error) {
      if (error instanceof ApiError) {
        console.info(`unpublished ${demo.slug}: ${error.message}`);
        return "unpublished";
      }
      throw error;
    }
  } catch (error) {
    const name = error instanceof Error ? error.name : "unknown error";
    console.info(`failed ${demo.slug} (${name})`);
    return "failed";
  }
}

async function main(): Promise<void> {
  assertSafeEnvironment();

  const all = await fetchDemoProducts();
  const selected = selectDemoProducts(all, DEMO_PER_CATEGORY, DEMO_MAX_TOTAL);
  const demos = selected.map((source, index) =>
    buildDemoProduct(source, index),
  );

  const categoryIds = await ensureCategories(demos);

  const existingProducts = await productService.listProducts();
  const existingSlugs = new Set(
    existingProducts.map((product) => product.slug),
  );

  const counts: Counts = {
    created: 0,
    skipped: 0,
    unpublished: 0,
    failed: 0,
  };

  // Sequential on purpose: category, variant and inventory writes share the
  // same records, and ordered output is easier to read.
  for (const demo of demos) {
    const outcome = await seedProduct(demo, categoryIds, existingSlugs);
    counts[outcome] += 1;
  }

  console.info(
    `created ${counts.created}, skipped ${counts.skipped}, unpublished ${counts.unpublished}, failed ${counts.failed}`,
  );

  if (counts.failed > 0) {
    process.exitCode = 1;
  }
}

main().catch((error: unknown) => {
  if (error instanceof SeedError) {
    console.error(error.message);
  } else {
    console.error("Demo catalog seed failed.");
  }
  process.exitCode = 1;
});
