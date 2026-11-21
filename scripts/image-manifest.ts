/**
 * Pure helpers and types for the Cloudinary seed image manifest.
 *
 * No SDK, no network, and no filesystem side effects live here.
 */
import { isImageFile, sortImageFiles } from "./tech-catalog";

export { isImageFile, sortImageFiles };

export type SeedEnv = "prod" | "dev";

/**
 * Matches `HERO_IMAGE_PUBLIC_ID_PREFIX` (`commerce-core/homepage/`) in
 * `src/modules/content/validation.ts` so `updateHomepageContent` accepts it.
 */
export const HERO_PUBLIC_ID = "commerce-core/homepage/seed-hero";
export const DEV_HERO_PUBLIC_ID = "commerce-core/homepage/dev-hero";

export function heroPublicIdFor(env: SeedEnv = "prod"): string {
  return env === "dev" ? DEV_HERO_PUBLIC_ID : HERO_PUBLIC_ID;
}

export function manifestFilenameFor(env: SeedEnv = "prod"): string {
  return env === "dev" ? "image-manifest.dev.json" : "image-manifest.json";
}

export type ManifestHero = {
  publicId: string;
  url: string;
  width: number;
  height: number;
  format: string;
  bytes: number;
  sha256: string;
};

export type ManifestImage = ManifestHero & {
  slug: string;
  order: number;
};

export type Manifest = {
  version: 1;
  generatedAt: string;
  images: ManifestImage[];
  hero: ManifestHero | null;
};

export function buildPublicId(
  slug: string,
  order: number,
  env: SeedEnv = "prod",
): string {
  const folder = env === "dev" ? "seed-dev" : "seed";
  return `commerce-core/${folder}/${slug}/${order}`;
}

/**
 * Merge newly uploaded image entries into a previous manifest.
 * Keeps entries for (slug, order) pairs not re-uploaded, replaces matching
 * pairs, and returns images sorted by slug then order.
 */
export function mergeManifest(
  previous: Manifest | null,
  uploadedEntries: readonly ManifestImage[],
  hero: ManifestHero | null = previous?.hero ?? null,
  generatedAt: string = new Date().toISOString(),
): Manifest {
  const byKey = new Map<string, ManifestImage>();

  for (const entry of previous?.images ?? []) {
    byKey.set(`${entry.slug}:${entry.order}`, entry);
  }
  for (const entry of uploadedEntries) {
    byKey.set(`${entry.slug}:${entry.order}`, entry);
  }

  const images = [...byKey.values()].sort((a, b) => {
    const slugCmp = a.slug.localeCompare(b.slug, "en");
    return slugCmp !== 0 ? slugCmp : a.order - b.order;
  });

  return {
    version: 1,
    generatedAt,
    images,
    hero,
  };
}
