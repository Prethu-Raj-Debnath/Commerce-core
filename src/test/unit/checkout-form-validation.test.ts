import { describe, expect, it } from "vitest";

import {
  validateCheckoutForm,
  type CheckoutFormValues,
} from "@/components/storefront/checkout-form";

function values(
  overrides: Partial<CheckoutFormValues> = {},
): CheckoutFormValues {
  return {
    email: "buyer@example.com",
    confirmEmail: "buyer@example.com",
    name: "Ada Lovelace",
    line1: "1 Analytical Way",
    line2: "",
    city: "London",
    region: "",
    postalCode: "SW1A 1AA",
    country: "GB",
    ...overrides,
  };
}

describe("validateCheckoutForm — guest email confirmation", () => {
  it("accepts matching emails", () => {
    expect(validateCheckoutForm(values(), true)).toBeNull();
  });

  it("accepts a case or whitespace difference because checkout normalises the address", () => {
    expect(
      validateCheckoutForm(
        values({ confirmEmail: "  Buyer@Example.com  " }),
        true,
      ),
    ).toBeNull();
  });

  it("blocks a mismatch with a clear message", () => {
    expect(
      validateCheckoutForm(values({ confirmEmail: "other@example.com" }), true),
    ).toBe("Email addresses do not match.");
  });

  it("blocks an empty confirmation before checking the match", () => {
    expect(
      validateCheckoutForm(values({ confirmEmail: "   " }), true),
    ).toBe("Confirm your email address.");
  });

  it("still validates the primary email first", () => {
    expect(
      validateCheckoutForm(values({ email: "not-an-email" }), true),
    ).toBe("Enter an email address that contains @.");
  });
});

describe("validateCheckoutForm — signed-in users", () => {
  it("does not require a confirmation field", () => {
    expect(
      validateCheckoutForm(values({ confirmEmail: "" }), false),
    ).toBeNull();
  });

  it("ignores a stray confirmation value", () => {
    expect(
      validateCheckoutForm(values({ confirmEmail: "other@example.com" }), false),
    ).toBeNull();
  });
});
