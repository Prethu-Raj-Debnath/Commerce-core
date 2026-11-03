/**
 * Guest order access token (DEC-034): 32 random bytes, base64url, 43 chars.
 * It is a per-order read capability. Never log it.
 */
import { randomBytes } from "node:crypto";

export function generateOrderAccessToken(): string {
  return randomBytes(32).toString("base64url");
}
