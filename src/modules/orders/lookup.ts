/**
 * Guest order-link lookup input and response copy (DEC-054).
 *
 * The same message is used by the route handler and the lookup form so the
 * client and server can never drift into a more revealing response. Validation
 * stays here because Orders owns the order-number and email inputs it will be
 * asked to match.
 */
import { z } from "zod";

/**
 * Deliberately indistinguishable from a successful request. Callers must not
 * add "not found", "already sent", or timing-specific variants.
 */
export const ORDER_LOOKUP_GENERIC_MESSAGE =
  "If an order matches, we've emailed the link";

export const orderLookupSchema = z.object({
  orderNumber: z.coerce.number().int().positive().max(999_999_999),
  // Same normalisation as checkout input (DEC-031); the SQL comparison is also
  // case-insensitive, so the matching rule does not depend on this transform.
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
});

export type OrderLookupInput = z.infer<typeof orderLookupSchema>;
