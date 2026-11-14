import { z } from "zod";

import { safeRedirectTarget } from "@/lib/utils";

/**
 * Validates a CTA link destination.
 *
 * Rules:
 * - Must NOT contain any whitespace or ASCII control characters.
 * - Allowed formats:
 *   1. HTTPS URL: `https://...` with valid host.
 *   2. Same-origin relative path: starting with a single `/` (not `//`, `/\`, etc.)
 *      that safeRedirectTarget preserves without alteration.
 * - Explicitly rejects:
 *   - `http://`
 *   - `javascript:`
 *   - `data:`
 *   - Protocol-relative (`//...`)
 *   - Backslash variants (`/\...`, `\\...`)
 *   - Embedded tabs, newlines, null bytes, or spaces.
 */
export function isValidCtaHref(href: string): boolean {
  if (typeof href !== "string") return false;

  // Reject whitespace or control characters anywhere
  if (/[\s\x00-\x1F\x7F]/.test(href)) {
    return false;
  }

  // Reject protocol-relative or backslash paths
  if (href.startsWith("//") || href.startsWith("/\\") || href.startsWith("\\")) {
    return false;
  }

  // 1. External HTTPS URL
  if (href.startsWith("https://")) {
    try {
      const parsed = new URL(href);
      return parsed.protocol === "https:" && parsed.hostname.length > 0;
    } catch {
      return false;
    }
  }

  // 2. Same-origin relative path
  if (href.startsWith("/")) {
    const safe = safeRedirectTarget(href);
    return safe === href;
  }

  return false;
}

export const HERO_IMAGE_PUBLIC_ID_PREFIX = "commerce-core/homepage/";

/**
 * A hero image URL must be an https URL served by this project's Cloudinary
 * account. The cloud-name-dependent part is skipped when the environment is
 * unavailable at validation time; the service performs the same check again
 * and rejects the request with a BadRequestError.
 */
export function isValidHeroImageUrl(
  url: string,
  cloudName = process.env.CLOUDINARY_CLOUD_NAME,
): boolean {
  if (!cloudName) return false;

  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === "https:" &&
      parsed.hostname === "res.cloudinary.com" &&
      parsed.pathname.startsWith(`/${cloudName}/`)
    );
  } catch {
    return false;
  }
}

const heroImageSchema = z
  .object({
    publicId: z
      .string()
      .trim()
      .min(1, "Hero image public ID is required."),
    url: z.string().trim().min(1, "Hero image URL is required."),
  })
  .refine((image) => image.publicId.startsWith(HERO_IMAGE_PUBLIC_ID_PREFIX), {
    message: 'Hero image public ID must start with "commerce-core/homepage/".',
    path: ["publicId"],
  })
  .refine(
    (image) =>
      !process.env.CLOUDINARY_CLOUD_NAME ||
      isValidHeroImageUrl(image.url, process.env.CLOUDINARY_CLOUD_NAME),
    {
      message:
        "Hero image URL must be an https URL on this Cloudinary account.",
      path: ["url"],
    },
  );

const uuidSchema = z.string().uuid("Invalid collection ID.");

export const updateHomepageSchema = z
  .object({
    heading: z
      .string()
      .trim()
      .min(1, "Heading must be between 1 and 120 characters.")
      .max(120, "Heading must be between 1 and 120 characters."),
    subheading: z
      .string()
      .trim()
      .max(300, "Subheading must be at most 300 characters.")
      .nullable()
      .optional()
      .transform((val) => (val && val.length > 0 ? val : null)),
    ctaLabel: z
      .string()
      .trim()
      .max(40, "CTA label must be at most 40 characters.")
      .nullable()
      .optional()
      .transform((val) => (val && val.length > 0 ? val : null)),
    ctaHref: z
      .string()
      .trim()
      .nullable()
      .optional()
      .transform((val) => (val && val.length > 0 ? val : null)),
    collectionIds: z
      .array(uuidSchema)
      .max(4, "At most 4 featured collections are allowed.")
      .refine(
        (ids) => new Set(ids).size === ids.length,
        "Featured collections must not contain duplicates.",
      )
      .optional()
      .default([]),
    heroImage: heroImageSchema.nullable().optional(),
  })
  .refine(
    (data) => {
      const hasLabel = Boolean(data.ctaLabel);
      const hasHref = Boolean(data.ctaHref);
      return (hasLabel && hasHref) || (!hasLabel && !hasHref);
    },
    {
      message: "CTA label and href must both be provided, or both be empty.",
      path: ["ctaHref"],
    },
  )
  .refine(
    (data) => {
      if (!data.ctaHref) return true;
      return isValidCtaHref(data.ctaHref);
    },
    {
      message: "CTA destination must be a relative path starting with '/' or an https:// URL.",
      path: ["ctaHref"],
    },
  );

export type UpdateHomepageInput = z.input<typeof updateHomepageSchema>;
export type UpdateHomepageData = z.output<typeof updateHomepageSchema>;
