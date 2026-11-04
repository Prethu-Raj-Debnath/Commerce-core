/**
 * Guest order access token (DEC-034): 32 random bytes, base64url, 43 chars.
 * It is a per-order read capability. Never log it.
 */
import { Buffer } from "node:buffer";
import { randomBytes, timingSafeEqual } from "node:crypto";

export function generateOrderAccessToken(): string {
  return randomBytes(32).toString("base64url");
}

/**
 * Compare a provided order access token with the stored one in constant time.
 *
 * A missing value on either side is never a match — notably, a customer order
 * stores `NULL`, so no supplied token can open it (DEC-034). A length
 * difference returns false without entering the constant-time comparison.
 * Neither value is ever logged.
 */
export function accessTokensMatch(
  expected: string | null,
  provided: string | null,
): boolean {
  if (expected === null || provided === null) {
    return false;
  }
  if (expected === "" || provided === "") {
    return false;
  }

  const expectedBuffer = Buffer.from(expected);
  const providedBuffer = Buffer.from(provided);

  if (expectedBuffer.length !== providedBuffer.length) {
    return false;
  }

  return timingSafeEqual(expectedBuffer, providedBuffer);
}
