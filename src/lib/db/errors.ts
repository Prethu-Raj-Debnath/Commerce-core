/**
 * Helpers for reading Postgres error codes out of driver errors.
 *
 * Services translate raw constraint violations into domain errors (unique →
 * ConflictError, FK/RESTRICT → NotFoundError or ConflictError) instead of
 * leaking driver detail to the API layer.
 */

function readCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) {
    return undefined;
  }
  const code = (error as { code?: unknown }).code;
  if (typeof code === "string") {
    return code;
  }
  // Some driver layers wrap the original Postgres error in `cause`.
  return readCode((error as { cause?: unknown }).cause);
}

export function pgErrorCode(error: unknown): string | undefined {
  return readCode(error);
}

/** `23505` — unique constraint violation. */
export function isUniqueViolation(error: unknown): boolean {
  return pgErrorCode(error) === "23505";
}

/** `23503` — foreign key violation (a referenced parent row is missing, e.g. a bad insert). */
export function isForeignKeyViolation(error: unknown): boolean {
  return pgErrorCode(error) === "23503";
}

/**
 * A delete rejected because other rows still reference the target. Postgres
 * reports these differently depending on the FK action:
 * - `23001` restrict_violation — `ON DELETE RESTRICT` (what this schema uses
 *   for delete guards, e.g. `product_categories.category_id`).
 * - `23503` foreign_key_violation — `ON DELETE NO ACTION`.
 * Both must be treated as a conflict on delete paths.
 */
export function isReferencedViolation(error: unknown): boolean {
  const code = pgErrorCode(error);
  return code === "23001" || code === "23503";
}
