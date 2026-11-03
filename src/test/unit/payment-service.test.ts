import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { createSession, constructorSpy } = vi.hoisted(() => ({
  createSession: vi.fn(),
  constructorSpy: vi.fn(),
}));

vi.mock("stripe", () => {
  class StripeMock {
    checkout = { sessions: { create: createSession } };

    constructor(key: string) {
      constructorSpy(key);
    }
  }

  return { default: StripeMock };
});

import { PaymentProviderError } from "@/lib/api/errors";
import { siteConfig } from "@/lib/config/site";
import {
  buildCheckoutSessionParams,
  createCheckoutSession,
  type CheckoutSessionInput,
} from "@/modules/payments/services/payment-service";

const NOW = new Date("2026-01-01T00:00:00.000Z");
const SESSION = {
  sessionId: "cs_test_unit",
  url: "https://checkout.stripe.test/cs_test_unit",
};

function checkoutInput(
  overrides: Partial<CheckoutSessionInput> = {},
): CheckoutSessionInput {
  return {
    orderId: "order-1",
    orderNumber: 1001,
    email: "buyer@example.com",
    total: 1999,
    currency: "USD",
    guestAccessToken: null,
    now: NOW,
    ...overrides,
  };
}

async function captureFailure(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => null,
    (error: unknown) => error,
  );
}

describe("buildCheckoutSessionParams", () => {
  it("builds a card-only payment session for the order total", () => {
    const params = buildCheckoutSessionParams(checkoutInput());

    expect(params.mode).toBe("payment");
    // stripe@23 replaced `payment_method_types` with this typed filter.
    expect(params.allowed_payment_method_types).toEqual(["card"]);
    expect(params.customer_email).toBe("buyer@example.com");
    expect(params.client_reference_id).toBe("order-1");
    expect(params.metadata).toEqual({
      orderId: "order-1",
      orderNumber: "1001",
    });
    expect(params.line_items).toEqual([
      {
        quantity: 1,
        price_data: {
          currency: "usd",
          unit_amount: 1999,
          product_data: { name: "Order ORD-1001" },
        },
      },
    ]);
    expect(params.cancel_url).toBe(`${siteConfig.url}/checkout/cancel`);
  });

  it("sets expires_at to now + 30 minutes + 60 seconds", () => {
    const params = buildCheckoutSessionParams(checkoutInput());

    expect(params.expires_at).toBe(
      Math.floor(NOW.getTime() / 1000) + 30 * 60 + 60,
    );
  });

  it("adds the access token to the success URL only for a guest", () => {
    const guest = buildCheckoutSessionParams(
      checkoutInput({ guestAccessToken: "guest-access-token" }),
    );
    expect(guest.success_url).toBe(
      `${siteConfig.url}/checkout/success?order=1001&token=guest-access-token`,
    );

    const customer = buildCheckoutSessionParams(checkoutInput());
    expect(customer.success_url).toBe(
      `${siteConfig.url}/checkout/success?order=1001`,
    );
    expect(customer.success_url).not.toContain("token=");
  });

  it("does not collect shipping or billing addresses", () => {
    const params = buildCheckoutSessionParams(checkoutInput());

    expect(params).not.toHaveProperty("shipping_address_collection");
    expect(params).not.toHaveProperty("billing_address_collection");
  });
});

describe("createCheckoutSession", () => {
  beforeEach(() => {
    createSession.mockReset();
    constructorSpy.mockReset();
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_unit");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("passes the built params and a per-order idempotency key", async () => {
    createSession.mockResolvedValue({
      id: SESSION.sessionId,
      url: SESSION.url,
    });

    const result = await createCheckoutSession(checkoutInput());

    expect(result).toEqual(SESSION);
    expect(createSession).toHaveBeenCalledWith(
      buildCheckoutSessionParams(checkoutInput()),
      { idempotencyKey: "checkout-session:order-1" },
    );
  });

  it("throws PaymentProviderError when the session has no url", async () => {
    createSession.mockResolvedValue({ id: "cs_test_no_url", url: null });

    const failure = await captureFailure(createCheckoutSession(checkoutInput()));

    expect(failure).toBeInstanceOf(PaymentProviderError);
  });

  it("converts an SDK failure into a generic error without the provider text", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    createSession.mockRejectedValue(
      new Error("sk_live_leaked provider-internal-detail"),
    );

    const failure = await captureFailure(createCheckoutSession(checkoutInput()));

    expect(failure).toBeInstanceOf(PaymentProviderError);
    expect(failure).toMatchObject({ message: "Payment provider error." });
    expect(JSON.stringify(failure)).not.toContain("sk_live_leaked");
    expect(JSON.stringify(failure)).not.toContain("provider-internal-detail");
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain("sk_live_leaked");
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain(
      "provider-internal-detail",
    );
  });

  it("throws PaymentProviderError at call time when the key is missing", async () => {
    vi.stubEnv("STRIPE_SECRET_KEY", "");

    const failure = await captureFailure(createCheckoutSession(checkoutInput()));

    expect(failure).toBeInstanceOf(PaymentProviderError);
    expect(createSession).not.toHaveBeenCalled();
  });
});
