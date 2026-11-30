/**
 * Product images (DEC-009, DEC-017, DEC-018).
 *
 * Thin Cloudinary wrapper plus the `product_images` persistence around it.
 * Deliberately NOT a provider abstraction — Cloudinary is the only provider
 * for V1, and this file is the single place its SDK is touched.
 */
import { and, asc, eq, inArray, sql } from "drizzle-orm";

import { BadRequestError, NotFoundError } from "@/lib/api/errors";
import { getCloudinary } from "@/lib/cloudinary/client";
import { db } from "@/lib/db/client";
import { productImages } from "@/lib/db/schema";
import { assertProductExists } from "./shared";

const ALLOWED_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
  "image/gif",
]);

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

export type ImageUpload = {
  data: Buffer;
  mimetype: string;
  size: number;
};

export type ProductImage = {
  id: string;
  productId: string;
  url: string;
  altText: string | null;
  sortOrder: number;
};

export type DirectProductImage = {
  publicId: string;
  url: string;
  altText?: string;
};

function assertValidImage(file: ImageUpload): void {
  if (!ALLOWED_IMAGE_TYPES.has(file.mimetype)) {
    throw new BadRequestError(
      `Unsupported image type "${file.mimetype}". Allowed: JPEG, PNG, WebP, AVIF, GIF.`,
    );
  }
  if (file.size > MAX_IMAGE_BYTES) {
    throw new BadRequestError("Image exceeds the 5 MB limit.");
  }
}

export async function uploadToCloudinary(
  file: ImageUpload,
  folder: string,
): Promise<{ publicId: string; url: string }> {
  assertValidImage(file);
  const client = getCloudinary();

  return new Promise((resolve, reject) => {
    const stream = client.uploader.upload_stream(
      { folder, resource_type: "image" },
      (error, result) => {
        if (error || !result) {
          reject(error ?? new Error("Cloudinary upload failed."));
          return;
        }
        resolve({ publicId: result.public_id, url: result.secure_url });
      },
    );
    stream.end(file.data);
  });
}

export async function deleteFromCloudinary(publicId: string): Promise<void> {
  const client = getCloudinary();
  await client.uploader.destroy(publicId, { resource_type: "image" });
}

export async function listProductImages(
  productId: string,
): Promise<ProductImage[]> {
  const rows = await db
    .select()
    .from(productImages)
    .where(eq(productImages.product_id, productId))
    .orderBy(asc(productImages.sort_order));

  return rows.map((row) => ({
    id: row.id,
    productId: row.product_id,
    url: row.url,
    altText: row.alt_text,
    sortOrder: row.sort_order,
  }));
}

export async function addProductImage(
  productId: string,
  file: ImageUpload,
  altText?: string,
): Promise<ProductImage> {
  assertValidImage(file);
  await assertProductExists(productId);

  const [{ maxOrder }] = await db
    .select({
      maxOrder: sql<number>`coalesce(max(${productImages.sort_order}), -1)`,
    })
    .from(productImages)
    .where(eq(productImages.product_id, productId));

  const uploaded = await uploadToCloudinary(
    file,
    `commerce-core/products/${productId}`,
  );

  try {
    const [row] = await db
      .insert(productImages)
      .values({
        product_id: productId,
        cloudinary_public_id: uploaded.publicId,
        url: uploaded.url,
        alt_text: altText ?? null,
        sort_order: Number(maxOrder) + 1,
      })
      .returning();

    return {
      id: row.id,
      productId: row.product_id,
      url: row.url,
      altText: row.alt_text,
      sortOrder: row.sort_order,
    };
  } catch (error) {
    // Compensate: don't leave an orphaned asset in Cloudinary if the row
    // failed to persist (e.g. product was deleted concurrently → FK error).
    await deleteFromCloudinary(uploaded.publicId).catch(() => undefined);
    throw error;
  }
}

/**
 * Validates that a direct-upload image URL is an HTTPS asset on this project's
 * configured Cloudinary account without path traversal segments (SEC-003).
 */
export function isValidCloudinaryImageUrl(
  url: string,
  cloudName = process.env.CLOUDINARY_CLOUD_NAME,
): boolean {
  if (!cloudName) {
    return false;
  }

  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === "https:" &&
      parsed.hostname === "res.cloudinary.com" &&
      parsed.pathname.startsWith(`/${cloudName}/`) &&
      !parsed.pathname.split("/").includes("..")
    );
  } catch {
    return false;
  }
}

function hasUnsafePublicIdSegments(publicId: string): boolean {
  return (
    publicId.includes("\\") ||
    publicId
      .split("/")
      .some((segment) => segment === "" || segment === "." || segment === "..")
  );
}

/**
 * Persist an image uploaded by the browser with a product-bound Cloudinary
 * signature. Both the `publicId` folder prefix and the Cloudinary delivery URL
 * are verified server-side (SEC-003).
 */
export async function addDirectProductImage(
  productId: string,
  image: DirectProductImage,
): Promise<ProductImage> {
  const expectedPrefix = `commerce-core/products/${productId}/`;
  if (
    !image.publicId.startsWith(expectedPrefix) ||
    hasUnsafePublicIdSegments(image.publicId)
  ) {
    throw new BadRequestError("Image does not belong to this product.");
  }

  if (!isValidCloudinaryImageUrl(image.url)) {
    throw new BadRequestError(
      "Image URL must be an https URL on this Cloudinary account.",
    );
  }

  await assertProductExists(productId);

  const [{ maxOrder }] = await db
    .select({
      maxOrder: sql<number>`coalesce(max(${productImages.sort_order}), -1)`,
    })
    .from(productImages)
    .where(eq(productImages.product_id, productId));

  const [row] = await db
    .insert(productImages)
    .values({
      product_id: productId,
      cloudinary_public_id: image.publicId,
      url: image.url,
      alt_text: image.altText ?? null,
      sort_order: Number(maxOrder) + 1,
    })
    .returning();

  return {
    id: row.id,
    productId: row.product_id,
    url: row.url,
    altText: row.alt_text,
    sortOrder: row.sort_order,
  };
}

/**
 * Server/seed-only helper to attach a pre-uploaded seed asset under
 * `commerce-core/seed/` (prod) or `commerce-core/seed-dev/` (dev) to a
 * product. Kept separate from `addDirectProductImage` so the browser-upload
 * per-product prefix boundary stays intact for HTTP routes.
 */
export async function attachSeedProductImage(
  productId: string,
  image: DirectProductImage,
): Promise<ProductImage> {
  const isSeedAsset =
    image.publicId.startsWith("commerce-core/seed/") ||
    image.publicId.startsWith("commerce-core/seed-dev/");
  if (!isSeedAsset) {
    throw new BadRequestError(
      "Seed image public ID must start with commerce-core/seed/ or commerce-core/seed-dev/.",
    );
  }

  await assertProductExists(productId);

  const [{ maxOrder }] = await db
    .select({
      maxOrder: sql<number>`coalesce(max(${productImages.sort_order}), -1)`,
    })
    .from(productImages)
    .where(eq(productImages.product_id, productId));

  const [row] = await db
    .insert(productImages)
    .values({
      product_id: productId,
      cloudinary_public_id: image.publicId,
      url: image.url,
      alt_text: image.altText ?? null,
      sort_order: Number(maxOrder) + 1,
    })
    .returning();

  return {
    id: row.id,
    productId: row.product_id,
    url: row.url,
    altText: row.alt_text,
    sortOrder: row.sort_order,
  };
}

export async function deleteProductImage(
  productId: string,
  imageId: string,
): Promise<void> {
  await assertProductExists(productId);

  const [row] = await db
    .select()
    .from(productImages)
    .where(
      and(
        eq(productImages.id, imageId),
        eq(productImages.product_id, productId),
      ),
    )
    .limit(1);

  if (!row) {
    throw new NotFoundError("Image not found.");
  }

  // Delete the asset first; if Cloudinary fails we keep the row so the
  // reference and the asset never drift apart.
  await deleteFromCloudinary(row.cloudinary_public_id);

  await db
    .delete(productImages)
    .where(
      and(
        eq(productImages.id, imageId),
        eq(productImages.product_id, productId),
      ),
    );
}

export async function reorderProductImages(
  productId: string,
  orderedIds: string[],
): Promise<void> {
  if (orderedIds.length === 0) {
    return;
  }

  const rows = await db
    .select({ id: productImages.id })
    .from(productImages)
    .where(eq(productImages.product_id, productId));

  const owned = new Set(rows.map((row) => row.id));
  const unknown = orderedIds.filter((id) => !owned.has(id));
  if (unknown.length > 0) {
    throw new BadRequestError("Some images do not belong to this product.", {
      unknown,
    });
  }

  await db.transaction(async (tx) => {
    for (const [index, id] of orderedIds.entries()) {
      await tx
        .update(productImages)
        .set({ sort_order: index })
        .where(inArray(productImages.id, [id]));
    }
  });
}
