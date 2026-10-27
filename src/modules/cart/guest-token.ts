/**
 * Guest cart token helpers (DEC-033). Pure cryptography only — this module
 * never touches cookies, `next/headers`, or the database. The route layer
 * owns reading and writing the httpOnly cookie; the cart service stores only
 * the SHA-256 hash.
 */
import { createHash, randomBytes } from "node:crypto";

export const GUEST_CART_COOKIE_NAME = "cart_token";

/** 30 days, the guest cookie's declared lifetime (DEC-033). */
export const GUEST_CART_COOKIE_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

const GUEST_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export function generateGuestToken(): { token: string; tokenHash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, tokenHash: hashGuestToken(token) };
}

export function hashGuestToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function isValidGuestToken(value: unknown): value is string {
  return typeof value === "string" && GUEST_TOKEN_PATTERN.test(value);
}
