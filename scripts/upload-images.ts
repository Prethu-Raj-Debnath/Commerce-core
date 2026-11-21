/**
 * Upload local `seed-images/` to Cloudinary once and record the resulting
 * public URLs/metadata in `scripts/data/image-manifest.json`.
 *
 * Usage:
 *   pnpm seed:upload [--force]
 */
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

import { getCloudinary } from "@/lib/cloudinary/client";

import {
  buildPublicId,
  heroPublicIdFor,
  manifestFilenameFor,
  mergeManifest,
  sortImageFiles,
  type Manifest,
  type ManifestHero,
  type ManifestImage,
  type SeedEnv,
} from "./image-manifest";

const SEED_IMAGES_DIR = path.resolve("seed-images");
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_IMAGES_PER_PRODUCT = 4;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const HERO_CANDIDATES = ["hero.jpg", "hero.jpeg", "hero.png", "hero.webp"];

function resolveSeedEnv(): SeedEnv {
  const idx = process.argv.indexOf("--env");
  const value = idx >= 0 ? process.argv[idx + 1] : undefined;
  return value === "dev" ? "dev" : "prod";
}

function sha256Of(buffer: Buffer): string {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

async function readExistingManifest(manifestPath: string): Promise<Manifest | null> {
  try {
    const raw = await fs.readFile(manifestPath, "utf8");
    const parsed = JSON.parse(raw) as Manifest;
    if (parsed && parsed.version === 1 && Array.isArray(parsed.images)) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

async function uploadBuffer(
  buffer: Buffer,
  publicId: string,
): Promise<{
  publicId: string;
  url: string;
  width: number;
  height: number;
  format: string;
  bytes: number;
}> {
  const client = getCloudinary();
  return new Promise((resolve, reject) => {
    const stream = client.uploader.upload_stream(
      {
        resource_type: "image",
        public_id: publicId,
        overwrite: true,
        invalidate: true,
        unique_filename: false,
        use_filename: false,
      },
      (error, result) => {
        if (error || !result) {
          reject(error ?? new Error("Cloudinary upload failed."));
          return;
        }
        resolve({
          publicId: result.public_id,
          url: result.secure_url,
          width: result.width,
          height: result.height,
          format: result.format,
          bytes: result.bytes,
        });
      },
    );
    stream.end(buffer);
  });
}

async function findLocalHeroPath(): Promise<string | null> {
  for (const name of HERO_CANDIDATES) {
    const candidate = path.join(SEED_IMAGES_DIR, name);
    try {
      const stat = await fs.stat(candidate);
      if (stat.isFile()) {
        return candidate;
      }
    } catch {
      // Try next extension.
    }
  }
  return null;
}

async function main(): Promise<void> {
  const force = process.argv.includes("--force");
  const env = resolveSeedEnv();
  const manifestPath = path.resolve("scripts/data", manifestFilenameFor(env));
  const heroPublicId = heroPublicIdFor(env);

  // Validate Cloudinary credentials up front (never print values).
  getCloudinary();

  const previous = await readExistingManifest(manifestPath);
  const prevByKey = new Map(
    (previous?.images ?? []).map((img) => [`${img.slug}:${img.order}`, img]),
  );

  let entries;
  try {
    entries = await fs.readdir(SEED_IMAGES_DIR, { withFileTypes: true });
  } catch {
    console.error("seed-images/ folder not found.");
    process.exitCode = 1;
    return;
  }

  const uploadedEntries: ManifestImage[] = [];
  let uploadedCount = 0;
  let skippedCount = 0;
  let failedCount = 0;

  const folders = entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b, "en"));

  for (const slug of folders) {
    if (!SLUG_PATTERN.test(slug)) {
      console.warn(`skip invalid slug folder: ${slug}`);
      continue;
    }

    const dir = path.join(SEED_IMAGES_DIR, slug);
    const dirEntries = await fs.readdir(dir, { withFileTypes: true });
    const files = sortImageFiles(
      dirEntries.filter((e) => e.isFile()).map((e) => e.name),
    ).slice(0, MAX_IMAGES_PER_PRODUCT);

    if (files.length === 0) {
      console.warn(`warn empty folder: ${slug}`);
      continue;
    }

    for (let i = 0; i < files.length; i += 1) {
      const order = i + 1;
      const filePath = path.join(dir, files[i]);
      const buffer = await fs.readFile(filePath);

      if (buffer.byteLength === 0 || buffer.byteLength > MAX_IMAGE_BYTES) {
        console.warn(`skip oversized/empty file: ${slug} #${order}`);
        continue;
      }

      const sha256 = sha256Of(buffer);
      const existing = prevByKey.get(`${slug}:${order}`);

      if (!force && existing && existing.sha256 === sha256) {
        console.info(`skipped (unchanged): ${slug} #${order}`);
        skippedCount += 1;
        continue;
      }

      try {
        const res = await uploadBuffer(buffer, buildPublicId(slug, order, env));
        uploadedEntries.push({
          slug,
          order,
          publicId: res.publicId,
          url: res.url,
          width: res.width,
          height: res.height,
          format: res.format,
          bytes: res.bytes,
          sha256,
        });
        uploadedCount += 1;
        console.info(`uploaded: ${slug} #${order}`);
      } catch {
        failedCount += 1;
        console.error(`failed: ${slug} #${order}`);
      }
    }
  }

  let hero: ManifestHero | null = previous?.hero ?? null;
  const heroPath = await findLocalHeroPath();
  if (heroPath) {
    const buffer = await fs.readFile(heroPath);
    if (buffer.byteLength === 0 || buffer.byteLength > MAX_IMAGE_BYTES) {
      console.warn("skip oversized/empty hero image");
    } else {
      const sha256 = sha256Of(buffer);
      if (
        !force &&
        hero &&
        hero.publicId === heroPublicId &&
        hero.sha256 === sha256
      ) {
        console.info("skipped (unchanged): hero");
        skippedCount += 1;
      } else {
        try {
          const res = await uploadBuffer(buffer, heroPublicId);
          hero = {
            publicId: res.publicId,
            url: res.url,
            width: res.width,
            height: res.height,
            format: res.format,
            bytes: res.bytes,
            sha256,
          };
          uploadedCount += 1;
          console.info("uploaded: hero");
        } catch {
          failedCount += 1;
          console.error("failed: hero");
        }
      }
    }
  }

  console.info(
    `summary: uploaded ${uploadedCount}, skipped (unchanged) ${skippedCount}, failed ${failedCount}`,
  );

  if (failedCount > 0) {
    console.error("One or more uploads failed; manifest not written.");
    process.exitCode = 1;
    return;
  }

  const merged = mergeManifest(previous, uploadedEntries, hero);
  await fs.mkdir(path.dirname(manifestPath), { recursive: true });
  await fs.writeFile(
    manifestPath,
    `${JSON.stringify(merged, null, 2)}\n`,
    "utf8",
  );
  console.info(
    `wrote manifest: ${merged.images.length} product images, hero: ${merged.hero ? "yes" : "no"}`,
  );
}

main().catch((error: unknown) => {
  const message =
    error instanceof Error && error.message.includes("Cloudinary is not configured")
      ? error.message
      : "Image upload failed.";
  console.error(message);
  process.exitCode = 1;
});
