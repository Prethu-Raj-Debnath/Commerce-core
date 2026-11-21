/**
 * Tech-store catalog seed entry point.
 *
 * Reads pre-uploaded Cloudinary metadata from `scripts/data/image-manifest.json`
 * (produced by `pnpm seed:upload`) and writes all catalog, inventory,
 * collection, and homepage records strictly through the existing domain
 * services — never with raw SQL and never uploading to Cloudinary.
 *
 * Idempotent by slug: existing categories, products, and collections are
 * reused without duplication.
 *
 * Usage:
 *   pnpm db:seed:tech [--dry-run]
 *   pnpm db:seed:tech:prod [--dry-run]
 */
import fs from "node:fs/promises";
import path from "node:path";

import { ApiError } from "@/lib/api/errors";
import * as categoryService from "@/modules/catalog/services/category-service";
import * as collectionService from "@/modules/catalog/services/collection-service";
import * as imageService from "@/modules/catalog/services/image-service";
import * as optionService from "@/modules/catalog/services/option-service";
import * as productService from "@/modules/catalog/services/product-service";
import * as variantService from "@/modules/catalog/services/variant-service";
import * as homepageService from "@/modules/content/services/homepage-service";
import * as inventoryService from "@/modules/inventory/service";

import {
  manifestFilenameFor,
  type Manifest,
  type ManifestImage,
  type SeedEnv,
} from "./image-manifest";
import { assertSafeEnvironment, SeedError } from "./seed-common";
import {
  altTextFor,
  DEFAULT_LOW_STOCK_THRESHOLD,
  TECH_CATEGORIES,
  TECH_COLLECTIONS,
  TECH_HOMEPAGE,
  TECH_PRODUCTS,
  type TechProductDefinition,
} from "./tech-catalog";

function resolveSeedEnv(): SeedEnv {
  const idx = process.argv.indexOf("--env");
  const value = idx >= 0 ? process.argv[idx + 1] : undefined;
  return value === "dev" ? "dev" : "prod";
}

type Outcome = "created" | "skipped" | "unpublished" | "failed";

type Summary = {
  categoriesCreated: number;
  categoriesSkipped: number;
  products: Record<Outcome, number>;
  unpublishedSlugs: string[];
  variantsCreated: number;
  imagesAdded: number;
  collectionsCreated: number;
  collectionsUpdated: number;
  heroUpdated: boolean;
};

async function readManifest(env: SeedEnv): Promise<Manifest> {
  const filename = manifestFilenameFor(env);
  const manifestPath = path.resolve("scripts/data", filename);
  const uploadCmd = env === "dev" ? "pnpm seed:upload:dev" : "pnpm seed:upload";

  let raw: string;
  try {
    raw = await fs.readFile(manifestPath, "utf8");
  } catch {
    throw new SeedError(
      `Missing scripts/data/${filename}. Run \`${uploadCmd}\` first.`,
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new SeedError(`scripts/data/${filename} is not valid JSON.`);
  }

  const manifest = parsed as Partial<Manifest>;
  if (manifest.version !== 1 || !Array.isArray(manifest.images)) {
    throw new SeedError(
      `scripts/data/${filename} does not match manifest version 1.`,
    );
  }

  return manifest as Manifest;
}

function groupImagesBySlug(
  images: readonly ManifestImage[],
): Map<string, ManifestImage[]> {
  const map = new Map<string, ManifestImage[]>();
  for (const img of images) {
    const list = map.get(img.slug) ?? [];
    list.push(img);
    map.set(img.slug, list);
  }
  for (const list of map.values()) {
    list.sort((a, b) => a.order - b.order);
  }
  return map;
}

async function ensureCategories(
  dryRun: boolean,
  summary: Summary,
): Promise<Map<string, string>> {
  const existing = await categoryService.listCategories();
  const categoryIds = new Map(existing.map((c) => [c.slug, c.id]));

  for (const cat of TECH_CATEGORIES) {
    if (categoryIds.has(cat.slug)) {
      summary.categoriesSkipped += 1;
      continue;
    }

    if (dryRun) {
      summary.categoriesCreated += 1;
      console.info(`[dry-run] create category: ${cat.slug}`);
      continue;
    }

    const created = await categoryService.createCategory({
      name: cat.name,
      slug: cat.slug,
    });
    categoryIds.set(cat.slug, created.id);
    summary.categoriesCreated += 1;
  }

  return categoryIds;
}

async function seedProduct(
  product: TechProductDefinition,
  categoryIds: Map<string, string>,
  productIdsBySlug: Map<string, string>,
  manifestImages: readonly ManifestImage[],
  dryRun: boolean,
  summary: Summary,
): Promise<Outcome> {
  if (productIdsBySlug.has(product.slug)) {
    console.info(`skip ${product.slug}`);
    return "skipped";
  }

  if (dryRun) {
    if (manifestImages.length === 0) {
      console.info(
        `[dry-run] create draft (no manifest images -> unpublished): ${product.slug} (${product.variants.length} variants)`,
      );
      summary.unpublishedSlugs.push(product.slug);
      return "unpublished";
    }
    console.info(
      `[dry-run] create & publish: ${product.slug} (${product.variants.length} variants, ${manifestImages.length} images)`,
    );
    summary.variantsCreated += product.variants.length;
    summary.imagesAdded += manifestImages.length;
    return "created";
  }

  try {
    const categoryId = categoryIds.get(product.categorySlug);
    if (!categoryId) {
      throw new Error(`Missing category for slug ${product.categorySlug}.`);
    }

    const created = await productService.createProduct({
      name: product.name,
      slug: product.slug,
      description: product.description,
    });
    productIdsBySlug.set(product.slug, created.id);

    // Create options and option values, keyed by [optionIndex][value] -> id
    const optionValueIdMaps: Array<Map<string, string>> = [];
    for (const opt of product.options) {
      const createdOption = await optionService.createOption(
        created.id,
        opt.name,
      );
      const valueMap = new Map<string, string>();
      for (const val of opt.values) {
        const createdVal = await optionService.createOptionValue(
          createdOption.id,
          val,
        );
        valueMap.set(val, createdVal.id);
      }
      optionValueIdMaps.push(valueMap);
    }

    // Create variants and set stock + low-stock threshold
    for (const variantDef of product.variants) {
      const optionValueIds = variantDef.optionValues.map((val, idx) => {
        const id = optionValueIdMaps[idx]?.get(val);
        if (!id) {
          throw new Error(
            `Option value "${val}" not found for ${product.slug}.`,
          );
        }
        return id;
      });

      const createdVariant = await variantService.createVariant(created.id, {
        sku: variantDef.sku,
        price: variantDef.price,
        optionValueIds,
      });
      summary.variantsCreated += 1;

      await inventoryService.setQuantity(createdVariant.id, variantDef.stock);
      await inventoryService.setLowStockThreshold(
        createdVariant.id,
        DEFAULT_LOW_STOCK_THRESHOLD,
      );
    }

    await productService.linkCategory(created.id, categoryId);

    // Skip attaching images if the product somehow already has images
    const existingImages = await imageService.listProductImages(created.id);
    let productImagesAdded = existingImages.length;

    if (existingImages.length === 0) {
      for (let i = 0; i < manifestImages.length; i += 1) {
        const img = manifestImages[i];
        await imageService.attachSeedProductImage(created.id, {
          publicId: img.publicId,
          url: img.url,
          altText: altTextFor(product.name, img.order),
        });
        productImagesAdded += 1;
        summary.imagesAdded += 1;
      }
    }

    if (productImagesAdded === 0) {
      console.info(`unpublished ${product.slug}: no manifest images`);
      summary.unpublishedSlugs.push(product.slug);
      return "unpublished";
    }

    try {
      await productService.publishProduct(created.id);
      console.info(`created ${product.slug}`);
      return "created";
    } catch (error) {
      if (error instanceof ApiError) {
        console.info(`unpublished ${product.slug}: ${error.message}`);
        summary.unpublishedSlugs.push(product.slug);
        return "unpublished";
      }
      throw error;
    }
  } catch (error) {
    const name = error instanceof Error ? error.name : "unknown error";
    console.info(`failed ${product.slug} (${name})`);
    return "failed";
  }
}

async function ensureCollections(
  productIdsBySlug: Map<string, string>,
  dryRun: boolean,
  summary: Summary,
): Promise<Map<string, string>> {
  const existing = await collectionService.listCollectionsAdmin();
  const collectionIds = new Map(existing.map((c) => [c.slug, c.id]));

  for (const col of TECH_COLLECTIONS) {
    const productIds = col.productSlugs
      .map((slug) => productIdsBySlug.get(slug))
      .filter((id): id is string => id !== undefined);

    if (dryRun) {
      const exists = collectionIds.has(col.slug);
      if (exists) {
        summary.collectionsUpdated += 1;
        console.info(
          `[dry-run] update collection: ${col.slug} (${col.productSlugs.length} products)`,
        );
      } else {
        summary.collectionsCreated += 1;
        console.info(
          `[dry-run] create collection: ${col.slug} (${col.productSlugs.length} products)`,
        );
      }
      continue;
    }

    let collectionId = collectionIds.get(col.slug);
    if (!collectionId) {
      const created = await collectionService.createCollection({
        name: col.name,
        slug: col.slug,
        description: col.description,
        isPublished: true,
      });
      collectionId = created.id;
      collectionIds.set(col.slug, collectionId);
      summary.collectionsCreated += 1;
    } else {
      await collectionService.updateCollection(collectionId, {
        isPublished: true,
      });
      summary.collectionsUpdated += 1;
    }

    await collectionService.setCollectionProducts(collectionId, productIds);
  }

  return collectionIds;
}

async function ensureHomepage(
  collectionIds: Map<string, string>,
  manifest: Manifest,
  dryRun: boolean,
  summary: Summary,
): Promise<void> {
  if (dryRun) {
    console.info(
      `[dry-run] update homepage (featured collections: ${TECH_HOMEPAGE.featuredCollectionSlugs.join(", ")}, hero image: ${manifest.hero ? "yes" : "none"})`,
    );
    summary.heroUpdated = Boolean(manifest.hero);
    return;
  }

  const featuredIds = TECH_HOMEPAGE.featuredCollectionSlugs
    .map((slug) => collectionIds.get(slug))
    .filter((id): id is string => id !== undefined);

  const heroImage = manifest.hero
    ? { publicId: manifest.hero.publicId, url: manifest.hero.url }
    : undefined;

  await homepageService.updateHomepageContent({
    heading: TECH_HOMEPAGE.heading,
    subheading: TECH_HOMEPAGE.subheading,
    ctaLabel: TECH_HOMEPAGE.ctaLabel,
    ctaHref: TECH_HOMEPAGE.ctaHref,
    collectionIds: featuredIds,
    ...(heroImage ? { heroImage } : {}),
  });

  summary.heroUpdated = Boolean(heroImage);
}

async function main(): Promise<void> {
  assertSafeEnvironment();

  const dryRun = process.argv.includes("--dry-run");
  const env = resolveSeedEnv();
  if (dryRun) {
    console.info("Running tech-store seed in --dry-run mode (no writes).");
  }

  const manifest = await readManifest(env);
  const imagesBySlug = groupImagesBySlug(manifest.images);

  const summary: Summary = {
    categoriesCreated: 0,
    categoriesSkipped: 0,
    products: { created: 0, skipped: 0, unpublished: 0, failed: 0 },
    unpublishedSlugs: [],
    variantsCreated: 0,
    imagesAdded: 0,
    collectionsCreated: 0,
    collectionsUpdated: 0,
    heroUpdated: false,
  };

  const categoryIds = await ensureCategories(dryRun, summary);

  const existingProducts = await productService.listProducts();
  const productIdsBySlug = new Map(
    existingProducts.map((product) => [product.slug, product.id]),
  );

  for (const product of TECH_PRODUCTS) {
    const outcome = await seedProduct(
      product,
      categoryIds,
      productIdsBySlug,
      imagesBySlug.get(product.slug) ?? [],
      dryRun,
      summary,
    );
    summary.products[outcome] += 1;
  }

  const collectionIds = await ensureCollections(
    productIdsBySlug,
    dryRun,
    summary,
  );
  await ensureHomepage(collectionIds, manifest, dryRun, summary);

  console.info(
    [
      `categories: created ${summary.categoriesCreated}, skipped ${summary.categoriesSkipped}`,
      `products: created ${summary.products.created}, skipped ${summary.products.skipped}, unpublished ${summary.products.unpublished}, failed ${summary.products.failed}`,
      `variants created: ${summary.variantsCreated}`,
      `images added: ${summary.imagesAdded}`,
      `collections: created ${summary.collectionsCreated}, updated ${summary.collectionsUpdated}`,
      `hero image set: ${summary.heroUpdated ? "yes" : "no"}`,
    ].join("\n"),
  );

  if (summary.unpublishedSlugs.length > 0) {
    console.info(`unpublished slugs: ${summary.unpublishedSlugs.join(", ")}`);
  }

  if (summary.products.failed > 0) {
    process.exitCode = 1;
  }
}

main().catch((error: unknown) => {
  if (error instanceof SeedError) {
    console.error(error.message);
  } else {
    console.error("Tech catalog seed failed.");
  }
  process.exitCode = 1;
});
