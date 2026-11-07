import { z } from "zod";

const slugSchema = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    "Slug must be lowercase with words separated by hyphens.",
  );

const uuid = z.uuid();

/* Categories */

export const createCategorySchema = z.object({
  name: z.string().trim().min(1).max(120),
  slug: slugSchema,
  parentId: uuid.nullable().optional(),
});

export const updateCategorySchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    slug: slugSchema.optional(),
    parentId: uuid.nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "Provide at least one field to update.",
  });

/* Products */

export const defaultVariantSchema = z.object({
  sku: z.string().trim().min(1).max(120),
  price: z.number().int().min(0),
});

export const createProductSchema = z.object({
  name: z.string().trim().min(1).max(200),
  slug: slugSchema,
  description: z.string().max(5000).nullable().optional(),
  categoryIds: z.array(uuid).optional(),
  // DEC-016: an option-less product still needs a variant for price/SKU.
  defaultVariant: defaultVariantSchema.optional(),
});

export const updateProductSchema = z
  .object({
    name: z.string().trim().min(1).max(200).optional(),
    slug: slugSchema.optional(),
    description: z.string().max(5000).nullable().optional(),
    isDisabled: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "Provide at least one field to update.",
  });

export const listProductsQuerySchema = z.object({
  status: z.enum(["draft", "published"]).optional(),
  q: z.string().trim().max(200).optional(),
});

/* Storefront reads (Phase B) */

export const STOREFRONT_SORT_OPTIONS = [
  "featured",
  "newest",
  "price-asc",
  "price-desc",
  "relevance",
] as const;

export type StorefrontSort = (typeof STOREFRONT_SORT_OPTIONS)[number];

export const storefrontSortSchema = z.enum(STOREFRONT_SORT_OPTIONS);

export const storefrontListQuerySchema = z.object({
  // DEC-011 search over product name + description. Trimmed so blank or
  // whitespace-only input collapses to "" — the service treats that as "no
  // query", never a restrictive empty search.
  q: z.string().trim().max(200).optional(),
  categorySlug: slugSchema.optional(),
  collectionSlug: slugSchema.optional(),
  minPrice: z.coerce.number().int().min(0).optional(),
  maxPrice: z.coerce.number().int().min(0).optional(),
  inStock: z
    .enum(["true", "false"])
    .transform((value) => value === "true")
    .optional(),
  sort: storefrontSortSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(24),
});

export type StorefrontListInput = z.input<typeof storefrontListQuerySchema>;
export type StorefrontListQuery = z.output<typeof storefrontListQuerySchema>;

export const linkCategorySchema = z.object({
  categoryId: uuid,
});

/* Variants */

export const createVariantSchema = z.object({
  sku: z.string().trim().min(1).max(120),
  price: z.number().int().min(0),
  imageId: uuid.nullable().optional(),
  optionValueIds: z.array(uuid).optional(),
});

export const updateVariantSchema = z
  .object({
    sku: z.string().trim().min(1).max(120).optional(),
    price: z.number().int().min(0).optional(),
    imageId: uuid.nullable().optional(),
    optionValueIds: z.array(uuid).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "Provide at least one field to update.",
  });

/* Inventory */

export const updateInventorySchema = z
  .object({
    quantity: z.number().int().min(0).optional(),
    delta: z.number().int().optional(),
    lowStockThreshold: z.number().int().min(0).optional(),
  })
  .refine(
    (value) => !(value.quantity !== undefined && value.delta !== undefined),
    { message: "Provide either quantity or delta, not both." },
  )
  .refine(
    (value) =>
      value.quantity !== undefined ||
      value.delta !== undefined ||
      value.lowStockThreshold !== undefined,
    { message: "Provide at least one field to update." },
  );

/* Options */

export const createOptionSchema = z.object({
  name: z.string().trim().min(1).max(80),
});

export const updateOptionSchema = z.object({
  name: z.string().trim().min(1).max(80),
});

export const createOptionValueSchema = z.object({
  value: z.string().trim().min(1).max(80),
});

export const updateOptionValueSchema = z.object({
  value: z.string().trim().min(1).max(80),
});

/* Images */

export const reorderImagesSchema = z.object({
  imageIds: z.array(uuid),
});

export type CreateCategoryInput = z.infer<typeof createCategorySchema>;
export type UpdateCategoryInput = z.infer<typeof updateCategorySchema>;
export type CreateProductInput = z.infer<typeof createProductSchema>;
export type UpdateProductInput = z.infer<typeof updateProductSchema>;
export type CreateVariantInput = z.infer<typeof createVariantSchema>;
export type UpdateVariantInput = z.infer<typeof updateVariantSchema>;
export type UpdateInventoryInput = z.infer<typeof updateInventorySchema>;
export type LinkCategoryInput = z.infer<typeof linkCategorySchema>;

/* Collections */
export * from "./collection-validation";
