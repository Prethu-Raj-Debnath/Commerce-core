import Stripe from "stripe";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PaymentProviderError } from "@/lib/api/errors";
import {
  verifyWebhookEvent,
  WebhookSignatureError,
  type ProviderEvent,
} from "@/modules/payments/services/payment-service";

const SECRET = "whsec_test_webhook_verification";
const ORDER_ID = "8f14e45f-ceea-4c8f-a3f4-0a0f9d6b7c12";
const OTHER_ORDER_ID = "0d2a2b3c-4d5e-4f60-8a9b-1c2d3e4f5a6b";

// A local client only computes signatures; it makes no network call.
const stripe = new Stripe("sk_test_webhook_verification");

type SessionOverrides = {
  id?: string;
  client_reference_id?: string | null;
  metadata?: Record<string, string> | null;
  payment_intent?: string | { id: string } | null;
  payment_status?: string;
  amount_total?: number | null;
  currency?: string | null;
};

function payload(
  type = "checkout.session.completed",
  overrides: SessionOverrides = {},
): string {
  return JSON.stringify({
    id: "evt_test_verification",
    object: "event",
    type,
    data: {
      object: {
        id: "cs_test_verification",
        object: "checkout.session",
        client_reference_id: ORDER_ID,
        metadata: { orderId: OTHER_ORDER_ID, orderNumber: "1001" },
        payment_intent: "pi_test_verification",
        payment_status: "paid",
        amount_total: 1999,
        currency: "USD",
        ...overrides,
      },
    },
  });
}

function sign(
  body: string,
  options: { secret?: string; timestamp?: number } = {},
): string {
  return stripe.webhooks.generateTestHeaderString({
    payload: body,
    secret: options.secret ?? SECRET,
    ...(options.timestamp !== undefined
      ? { timestamp: options.timestamp }
      : {}),
  });
}

function captureFailure(action: () => unknown): unknown {
  try {
    action();
  } catch (error) {
    return error;
  }
  return null;
}

beforeEach(() => {
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", SECRET);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("verifyWebhookEvent — mapping", () => {
  it("maps a completed session to a ProviderEvent", () => {
    const body = payload();

    const event: ProviderEvent = verifyWebhookEvent(body, sign(body));

    expect(event).toEqual({
      id: "evt_test_verification",
      type: "checkout.session.completed",
      orderId: ORDER_ID,
      sessionId: "cs_test_verification",
      paymentIntentId: "pi_test_verification",
      paymentStatus: "paid",
      amountTotal: 1999,
      currency: "usd",
    });
  });

  it("maps an expired session the same way", () => {
    const body = payload("checkout.session.expired", {
      payment_status: "unpaid",
      payment_intent: null,
    });

    const event = verifyWebhookEvent(body, sign(body));

    expect(event).toEqual({
      id: "evt_test_verification",
      type: "checkout.session.expired",
      orderId: ORDER_ID,
      sessionId: "cs_test_verification",
      paymentIntentId: null,
      paymentStatus: "unpaid",
      amountTotal: 1999,
      currency: "usd",
    });
  });

  it("prefers client_reference_id over metadata.orderId", () => {
    const body = payload();

    const event = verifyWebhookEvent(body, sign(body));

    expect(event.orderId).toBe(ORDER_ID);
    expect(event.orderId).not.toBe(OTHER_ORDER_ID);
  });

  it("falls back to metadata.orderId when client_reference_id is not a UUID", () => {
    const body = payload("checkout.session.completed", {
      client_reference_id: "not-a-uuid",
      metadata: { orderId: OTHER_ORDER_ID },
    });

    const event = verifyWebhookEvent(body, sign(body));

    expect(event.orderId).toBe(OTHER_ORDER_ID);
  });

  it("falls back to metadata.orderId when client_reference_id is null", () => {
    const body = payload("checkout.session.completed", {
      client_reference_id: null,
      metadata: { orderId: OTHER_ORDER_ID },
    });

    expect(verifyWebhookEvent(body, sign(body)).orderId).toBe(OTHER_ORDER_ID);
  });

  it("returns a null orderId when neither value has the UUID shape", () => {
    const body = payload("checkout.session.completed", {
      client_reference_id: "not-a-uuid",
      metadata: { orderId: "also-not-a-uuid" },
    });

    expect(verifyWebhookEvent(body, sign(body)).orderId).toBeNull();
  });

  it("accepts a string payment_intent", () => {
    const body = payload("checkout.session.completed", {
      payment_intent: "pi_string",
    });

    expect(verifyWebhookEvent(body, sign(body)).paymentIntentId).toBe(
      "pi_string",
    );
  });

  it("accepts an expanded payment_intent object", () => {
    const body = payload("checkout.session.completed", {
      payment_intent: { id: "pi_expanded" },
    });

    expect(verifyWebhookEvent(body, sign(body)).paymentIntentId).toBe(
      "pi_expanded",
    );
  });

  it("keeps the raw amount and lowercases the currency", () => {
    const body = payload("checkout.session.completed", {
      amount_total: 2599,
      currency: "UsD",
    });

    const event = verifyWebhookEvent(body, sign(body));

    expect(event.amountTotal).toBe(2599);
    expect(event.currency).toBe("usd");
  });

  it("returns only id and type for an unrelated event type", () => {
    const body = payload("payment_intent.succeeded", {
      id: "pi_unrelated",
    });

    const event = verifyWebhookEvent(body, sign(body));

    expect(event).toEqual({
      id: "evt_test_verification",
      type: "payment_intent.succeeded",
      orderId: null,
      sessionId: null,
      paymentIntentId: null,
      paymentStatus: null,
      amountTotal: null,
      currency: null,
    });
  });
});

describe("verifyWebhookEvent — signature failures", () => {
  it("rejects a tampered body", () => {
    const body = payload();
    const header = sign(body);
    const tampered = body.replace('"paid"', '"unpaid"');

    const failure = captureFailure(() => verifyWebhookEvent(tampered, header));

    expect(failure).toBeInstanceOf(WebhookSignatureError);
  });

  it("rejects a signature made with a different secret", () => {
    const body = payload();
    const header = sign(body, { secret: "whsec_test_other_secret" });

    const failure = captureFailure(() => verifyWebhookEvent(body, header));

    expect(failure).toBeInstanceOf(WebhookSignatureError);
  });

  it("rejects a missing signature header", () => {
    const body = payload();

    const failure = captureFailure(() => verifyWebhookEvent(body, null));

    expect(failure).toBeInstanceOf(WebhookSignatureError);
  });

  it("rejects an empty signature header", () => {
    const body = payload();

    const failure = captureFailure(() => verifyWebhookEvent(body, ""));

    expect(failure).toBeInstanceOf(WebhookSignatureError);
  });

  it("rejects a signature with an old timestamp", () => {
    const body = payload();
    const header = sign(body, {
      timestamp: Math.floor(Date.now() / 1000) - 1000,
    });

    const failure = captureFailure(() => verifyWebhookEvent(body, header));

    expect(failure).toBeInstanceOf(WebhookSignatureError);
  });

  it("throws PaymentProviderError when the webhook secret is missing", () => {
    const body = payload();
    const header = sign(body);
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", "");

    const failure = captureFailure(() => verifyWebhookEvent(body, header));

    expect(failure).toBeInstanceOf(PaymentProviderError);
    expect(failure).not.toBeInstanceOf(WebhookSignatureError);
  });

  it("never exposes the SDK's verification text in the thrown message", () => {
    const body = payload();
    const header = sign(body, { secret: "whsec_test_other_secret" });

    const failure = captureFailure(() => verifyWebhookEvent(body, header));

    expect(failure).toBeInstanceOf(WebhookSignatureError);
    if (!(failure instanceof Error)) {
      throw new Error("Expected an Error instance.");
    }

    expect(failure.message).toBe("Invalid webhook signature.");
    const serialized = JSON.stringify(failure) + failure.message;
    for (const sdkText of [
      "No signatures found",
      "Unable to extract timestamp",
      "Signature verification failed",
      "whsec_test_other_secret",
      header,
    ]) {
      expect(serialized).not.toContain(sdkText);
    }
  });
});
