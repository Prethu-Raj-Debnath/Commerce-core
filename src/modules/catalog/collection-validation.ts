import { z } from "zod";

export const collectionSlugSchema = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    "Slug must be lowercase with words separated by hyphens.",
  );

const uuid = z.string().uuid();

export const createCollectionSchema = z.object({
  name: z.string().trim().min(1).max(120),
  slug: collectionSlugSchema,
  description: z.string().max(5000).nullable().optional(),
  isPublished: z.boolean().optional().default(false),
});

export const updateCollectionSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    slug: collectionSlugSchema.optional(),
    description: z.string().max(5000).nullable().optional(),
    isPublished: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "Provide at least one field to update.",
  });

export const setCollectionProductsSchema = z.object({
  productIds: z
    .array(uuid)
    .max(200, "A collection cannot contain more than 200 products.")
    .refine((ids) => new Set(ids).size === ids.length, {
      message: "Product IDs must not contain duplicates.",
    }),
});

export type CreateCollectionInput = z.input<typeof createCollectionSchema>;
export type CreateCollectionData = z.output<typeof createCollectionSchema>;

export type UpdateCollectionInput = z.input<typeof updateCollectionSchema>;
export type UpdateCollectionData = z.output<typeof updateCollectionSchema>;

export type SetCollectionProductsInput = z.input<typeof setCollectionProductsSchema>;
export type SetCollectionProductsData = z.output<typeof setCollectionProductsSchema>;
