import { describe, expect, it } from "vitest";

import { accessTokensMatch } from "@/modules/orders/access-token";

const TOKEN = "A".repeat(43);
const OTHER_TOKEN = "B".repeat(43);

describe("accessTokensMatch", () => {
  it("returns true for equal tokens", () => {
    expect(accessTokensMatch(TOKEN, TOKEN)).toBe(true);
    expect(accessTokensMatch("short-token", "short-token")).toBe(true);
  });

  it("returns false for different tokens", () => {
    expect(accessTokensMatch(TOKEN, OTHER_TOKEN)).toBe(false);
  });

  it("returns false when either value is null", () => {
    expect(accessTokensMatch(null, TOKEN)).toBe(false);
    expect(accessTokensMatch(TOKEN, null)).toBe(false);
    expect(accessTokensMatch(null, null)).toBe(false);
  });

  it("returns false when either value is an empty string", () => {
    expect(accessTokensMatch("", TOKEN)).toBe(false);
    expect(accessTokensMatch(TOKEN, "")).toBe(false);
    expect(accessTokensMatch("", "")).toBe(false);
  });

  it("returns false without throwing when lengths differ", () => {
    expect(() => accessTokensMatch("short", "a-much-longer-token")).not.toThrow();
    expect(accessTokensMatch("short", "a-much-longer-token")).toBe(false);
    expect(accessTokensMatch(TOKEN, TOKEN.slice(0, 42))).toBe(false);
  });

  it("returns false for equal-length strings that differ", () => {
    const almost = `${"A".repeat(42)}C`;

    expect(almost).toHaveLength(TOKEN.length);
    expect(accessTokensMatch(TOKEN, almost)).toBe(false);
  });
});
