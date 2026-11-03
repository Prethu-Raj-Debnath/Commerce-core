import { describe, expect, it } from "vitest";

import { checkoutInputSchema } from "@/modules/checkout/validation";

type RawShipping = {
  name?: string;
  line1?: string;
  line2?: string;
  city?: string;
  region?: string;
  postalCode?: string;
  country?: string;
};

function rawInput(
  overrides: { email?: string; shipping?: RawShipping } = {},
) {
  return {
    email: overrides.email ?? "Buyer@Example.COM",
    shipping: {
      name: "Ada Lovelace",
      line1: "1 Analytical Way",
      city: "London",
      postalCode: "SW1A 1AA",
      country: "gb",
      ...overrides.shipping,
    },
  };
}

function parse(overrides: { email?: string; shipping?: RawShipping } = {}) {
  const result = checkoutInputSchema.safeParse(rawInput(overrides));
  if (!result.success) {
    throw new Error(`Expected valid input: ${JSON.stringify(result.error.issues)}`);
  }
  return result.data;
}

function rejects(overrides: { email?: string; shipping?: RawShipping }) {
  const result = checkoutInputSchema.safeParse(rawInput(overrides));
  expect(result.success).toBe(false);
}

describe("checkout input validation", () => {
  it("trims and lowercases the email", () => {
    const data = parse({ email: "  Buyer@Example.COM  " });

    expect(data.email).toBe("buyer@example.com");
  });

  it("rejects an invalid email", () => {
    rejects({ email: "not-an-email" });
    rejects({ email: "missing-domain@" });
  });

  it("rejects an email longer than 254 characters", () => {
    rejects({ email: `${"a".repeat(250)}@example.com` });
  });

  it("requires the non-optional shipping fields", () => {
    rejects({ shipping: { name: "" } });
    rejects({ shipping: { name: "   " } });
    rejects({ shipping: { line1: "" } });
    rejects({ shipping: { city: "" } });
    rejects({ shipping: { postalCode: "" } });
    rejects({ shipping: { country: "" } });
  });

  it("turns empty optional strings into undefined", () => {
    const data = parse({ shipping: { line2: "   ", region: "" } });

    expect(data.shipping.line2).toBeUndefined();
    expect(data.shipping.region).toBeUndefined();
  });

  it("keeps non-empty optional strings and trims them", () => {
    const data = parse({
      shipping: { line2: "  Flat 2  ", region: "  Greater London  " },
    });

    expect(data.shipping.line2).toBe("Flat 2");
    expect(data.shipping.region).toBe("Greater London");
  });

  it("trims required shipping fields", () => {
    const data = parse({
      shipping: { name: "  Ada Lovelace  ", line1: "  1 Analytical Way  " },
    });

    expect(data.shipping.name).toBe("Ada Lovelace");
    expect(data.shipping.line1).toBe("1 Analytical Way");
  });

  it("uppercases a two-letter country", () => {
    expect(parse({ shipping: { country: "gb" } }).shipping.country).toBe("GB");
    expect(parse({ shipping: { country: " us " } }).shipping.country).toBe("US");
  });

  it("rejects countries that are not exactly two letters", () => {
    rejects({ shipping: { country: "u" } });
    rejects({ shipping: { country: "USA" } });
    rejects({ shipping: { country: "12" } });
    rejects({ shipping: { country: "u1" } });
    rejects({ shipping: { country: "U-" } });
  });

  it("enforces maximum lengths", () => {
    rejects({ shipping: { name: "a".repeat(201) } });
    rejects({ shipping: { line1: "a".repeat(201) } });
    rejects({ shipping: { city: "a".repeat(101) } });
    rejects({ shipping: { region: "a".repeat(101) } });
    rejects({ shipping: { postalCode: "a".repeat(21) } });
  });
});
