import { z } from "zod";

/**
 * Checkout input (DEC-031). Email and shipping are the only customer-supplied
 * fields; card and billing details stay with Stripe.
 *
 * Country is uppercased then required to be exactly two letters A-Z. This is
 * a format check only — there is no ISO 3166-1 list in the codebase, so an
 * unknown-but-well-formed code (e.g. "ZZ") is accepted.
 */
function optionalTrimmed(max: number) {
  return z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((value) => (value === "" ? undefined : value));
}

export const checkoutInputSchema = z.object({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  shipping: z.object({
    name: z.string().trim().min(1).max(200),
    line1: z.string().trim().min(1).max(200),
    line2: optionalTrimmed(200),
    city: z.string().trim().min(1).max(100),
    region: optionalTrimmed(100),
    postalCode: z.string().trim().min(1).max(20),
    country: z
      .string()
      .trim()
      .toUpperCase()
      .pipe(z.string().regex(/^[A-Z]{2}$/)),
  }),
});

export type CheckoutInput = z.infer<typeof checkoutInputSchema>;
