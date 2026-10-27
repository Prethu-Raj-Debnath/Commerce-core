import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  GUEST_CART_COOKIE_MAX_AGE_SECONDS,
  GUEST_CART_COOKIE_NAME,
  generateGuestToken,
  hashGuestToken,
  isValidGuestToken,
} from "@/modules/cart/guest-token";

describe("guest cart tokens", () => {
  it("generates a 43-character base64url token and a 64-character hex hash", () => {
    const { token, tokenHash } = generateGuestToken();

    expect(token).toHaveLength(43);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(tokenHash).toHaveLength(64);
    expect(tokenHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("hashes deterministically with SHA-256", () => {
    const token = "A".repeat(43);
    const expected = createHash("sha256").update(token).digest("hex");

    expect(hashGuestToken(token)).toBe(expected);
    expect(hashGuestToken(token)).toBe(hashGuestToken(token));
  });

  it("generates distinct tokens", () => {
    const first = generateGuestToken();
    const second = generateGuestToken();

    expect(first.token).not.toBe(second.token);
    expect(first.tokenHash).not.toBe(second.tokenHash);
  });

  it("returns the hash of the generated token", () => {
    const { token, tokenHash } = generateGuestToken();

    expect(hashGuestToken(token)).toBe(tokenHash);
  });

  it("validates only 43-character base64url strings", () => {
    const { token } = generateGuestToken();

    expect(isValidGuestToken(token)).toBe(true);
    expect(isValidGuestToken(token.slice(0, 42))).toBe(false);
    expect(isValidGuestToken(`${token}A`)).toBe(false);
    expect(isValidGuestToken("!".repeat(43))).toBe(false);
    expect(isValidGuestToken(null)).toBe(false);
    expect(isValidGuestToken(undefined)).toBe(false);
    expect(isValidGuestToken(123)).toBe(false);
    expect(isValidGuestToken({})).toBe(false);
  });

  it("exports the cookie name and 30-day max age", () => {
    expect(GUEST_CART_COOKIE_NAME).toBe("cart_token");
    expect(GUEST_CART_COOKIE_MAX_AGE_SECONDS).toBe(30 * 24 * 60 * 60);
  });
});
