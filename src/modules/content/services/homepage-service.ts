import { asc, eq } from "drizzle-orm";

import { BadRequestError, NotFoundError } from "@/lib/api/errors";
import { siteConfig } from "@/lib/config/site";
import { db } from "@/lib/db/client";
import { homepageContent, homepageFeaturedCollections } from "@/lib/db/schema";
import {
  assertCollectionExists,
  listCollectionsAdmin,
  listPublishedCollections,
} from "@/modules/catalog/services/collection-service";
import { deleteFromCloudinary } from "@/modules/catalog/services/image-service";
import {
  listStorefrontProducts,
  type StorefrontProductCard,
} from "@/modules/catalog/services/storefront-service";
import {
  isValidHeroImageUrl,
  updateHomepageSchema,
  type UpdateHomepageInput,
} from "../validation";

export type HeroImage = {
  publicId: string;
  url: string;
};

export type FeaturedCollectionAdmin = {
  id: string;
  name: string;
  slug: string;
  isPublished: boolean;
  sortOrder: number;
};

export type HomepageHeroAdmin = {
  heading: string;
  subheading: string | null;
  ctaLabel: string | null;
  ctaHref: string | null;
  heroImage: HeroImage | null;
  updatedAt: Date | null;
};

export type HomepageContentAdmin = {
  hero: HomepageHeroAdmin;
  heading: string;
  subheading: string | null;
  ctaLabel: string | null;
  ctaHref: string | null;
  heroImage: HeroImage | null;
  updatedAt: Date | null;
  featuredCollections: FeaturedCollectionAdmin[];
};

export type StorefrontFeaturedCollection = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  products: StorefrontProductCard[];
};

export type HomepageStorefrontData = {
  hero: {
    heading: string;
    subheading: string | null;
    ctaLabel: string | null;
    ctaHref: string | null;
    heroImage: HeroImage | null;
  };
  featuredCollections: StorefrontFeaturedCollection[];
};

function toHeroImage(
  publicId: string | null,
  url: string | null,
): HeroImage | null {
  return publicId && url ? { publicId, url } : null;
}

/**
 * Returns admin homepage content: the saved row, or defaults taken from
 * siteConfig when no row exists; plus featured collections with metadata.
 */
export async function getHomepageContentAdmin(): Promise<HomepageContentAdmin> {
  const [contentRow] = await db
    .select()
    .from(homepageContent)
    .where(eq(homepageContent.id, 1))
    .limit(1);

  const hero: HomepageHeroAdmin = contentRow
    ? {
        heading: contentRow.hero_heading,
        subheading: contentRow.hero_subheading,
        ctaLabel: contentRow.cta_label,
        ctaHref: contentRow.cta_href,
        heroImage: toHeroImage(
          contentRow.hero_image_public_id,
          contentRow.hero_image_url,
        ),
        updatedAt: contentRow.updated_at,
      }
    : {
        heading: siteConfig.name,
        subheading: siteConfig.description,
        ctaLabel: null,
        ctaHref: null,
        heroImage: null,
        updatedAt: null,
      };

  const featuredRows = await db
    .select()
    .from(homepageFeaturedCollections)
    .orderBy(asc(homepageFeaturedCollections.sort_order));

  const allCollections = await listCollectionsAdmin();
  const collectionMap = new Map(allCollections.map((c) => [c.id, c]));

  const featuredCollections: FeaturedCollectionAdmin[] = [];
  for (const row of featuredRows) {
    const col = collectionMap.get(row.collection_id);
    if (col) {
      featuredCollections.push({
        id: col.id,
        name: col.name,
        slug: col.slug,
        isPublished: col.is_published,
        sortOrder: row.sort_order,
      });
    }
  }

  return {
    hero,
    heading: hero.heading,
    subheading: hero.subheading,
    ctaLabel: hero.ctaLabel,
    ctaHref: hero.ctaHref,
    heroImage: hero.heroImage,
    updatedAt: hero.updatedAt,
    featuredCollections,
  };
}

/**
 * Persists homepage content in ONE transaction: upsert the singleton row and
 * replace the featured list.
 *
 * Validates against duplicate collection IDs, unknown collection IDs, and >4 collections.
 *
 * Hero image semantics: `undefined` leaves the current image untouched, `null`
 * removes it, and an object sets it. A removed or replaced asset is deleted
 * from Cloudinary only after the database write succeeds.
 */
export async function updateHomepageContent(input: UpdateHomepageInput) {
  const data = updateHomepageSchema.parse(input);

  if (
    data.heroImage &&
    !isValidHeroImageUrl(data.heroImage.url, process.env.CLOUDINARY_CLOUD_NAME)
  ) {
    throw new BadRequestError(
      "Hero image must be an https image on this Cloudinary account.",
    );
  }

  // Validate collection IDs against Catalog service
  if (data.collectionIds.length > 0) {
    try {
      await Promise.all(
        data.collectionIds.map((id) => assertCollectionExists(id)),
      );
    } catch (error) {
      if (error instanceof NotFoundError) {
        throw new BadRequestError("One or more collections do not exist.");
      }
      throw error;
    }
  }

  const [existingRow] = await db
    .select({ publicId: homepageContent.hero_image_public_id })
    .from(homepageContent)
    .where(eq(homepageContent.id, 1))
    .limit(1);
  const previousHeroPublicId = existingRow?.publicId ?? null;

  // `undefined` means leave unchanged, so only spread when the caller supplied
  // a value. Insert defaults both columns to NULL when omitted.
  const heroImageColumns =
    data.heroImage === undefined
      ? undefined
      : data.heroImage === null
        ? { hero_image_public_id: null, hero_image_url: null }
        : {
            hero_image_public_id: data.heroImage.publicId,
            hero_image_url: data.heroImage.url,
          };

  const contentRow = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(homepageContent)
      .values({
        id: 1,
        hero_heading: data.heading,
        hero_subheading: data.subheading ?? null,
        cta_label: data.ctaLabel ?? null,
        cta_href: data.ctaHref ?? null,
        ...(heroImageColumns ?? {}),
        updated_at: new Date(),
      })
      .onConflictDoUpdate({
        target: homepageContent.id,
        set: {
          hero_heading: data.heading,
          hero_subheading: data.subheading ?? null,
          cta_label: data.ctaLabel ?? null,
          cta_href: data.ctaHref ?? null,
          ...(heroImageColumns ?? {}),
          updated_at: new Date(),
        },
      })
      .returning();

    await tx.delete(homepageFeaturedCollections);

    if (data.collectionIds.length > 0) {
      await tx.insert(homepageFeaturedCollections).values(
        data.collectionIds.map((collectionId, sortOrder) => ({
          collection_id: collectionId,
          sort_order: sortOrder,
        })),
      );
    }

    return row;
  });

  const removedOrReplaced =
    data.heroImage !== undefined &&
    (data.heroImage === null ||
      data.heroImage.publicId !== previousHeroPublicId);

  if (previousHeroPublicId && removedOrReplaced) {
    await deleteFromCloudinary(previousHeroPublicId).catch(() => undefined);
  }

  return contentRow;
}

/**
 * Returns public storefront homepage content: hero (row or defaults) plus
 * published featured collections in sort order, each with up to 8 products.
 *
 * Silently skips unpublished collections and collections with no purchasable products.
 * At most 4 collection queries run in parallel.
 */
export async function getHomepageForStorefront(): Promise<HomepageStorefrontData> {
  const [contentRow] = await db
    .select()
    .from(homepageContent)
    .where(eq(homepageContent.id, 1))
    .limit(1);

  const hero = {
    heading: contentRow?.hero_heading ?? siteConfig.name,
    subheading: contentRow ? contentRow.hero_subheading : siteConfig.description,
    ctaLabel: contentRow?.cta_label ?? null,
    ctaHref: contentRow?.cta_href ?? null,
    heroImage: toHeroImage(
      contentRow?.hero_image_public_id ?? null,
      contentRow?.hero_image_url ?? null,
    ),
  };

  const featuredRows = await db
    .select()
    .from(homepageFeaturedCollections)
    .orderBy(asc(homepageFeaturedCollections.sort_order));

  if (featuredRows.length === 0) {
    return { hero, featuredCollections: [] };
  }

  const publishedCollections = await listPublishedCollections();
  const publishedMap = new Map(publishedCollections.map((c) => [c.id, c]));

  // Only published collections in sort order, max 4
  const activeFeatured = featuredRows
    .map((row) => ({
      sortOrder: row.sort_order,
      collection: publishedMap.get(row.collection_id),
    }))
    .filter(
      (
        item,
      ): item is {
        sortOrder: number;
        collection: NonNullable<typeof item.collection>;
      } => Boolean(item.collection),
    )
    .slice(0, 4);

  if (activeFeatured.length === 0) {
    return { hero, featuredCollections: [] };
  }

  // At most 4 collection queries run in parallel
  const collectionProductResults = await Promise.all(
    activeFeatured.map(async ({ collection }) => {
      const listing = await listStorefrontProducts({
        collectionSlug: collection.slug,
        pageSize: 8,
      });
      return {
        id: collection.id,
        name: collection.name,
        slug: collection.slug,
        description: collection.description,
        products: listing.items,
      };
    }),
  );

  // Skip collections with no purchasable products silently
  const featuredCollections = collectionProductResults.filter(
    (col) => col.products.length > 0,
  );

  return { hero, featuredCollections };
}
