/**
 * Payments module — the only file that imports the Stripe SDK (DEC-002,
 * DEC-031). Checkout calls this service; no other module may construct a
 * Stripe client, build provider parameters, or read provider responses.
 *
 * The client is created lazily on first use, so importing this module never
 * requires `STRIPE_SECRET_KEY` and `next build` works without secrets.
 *
 * Logging: a provider failure is logged with its type/code only. The provider
 * message, request parameters, email, tokens, URLs, and keys are never logged.
 */
import Stripe from "stripe";

import { PaymentProviderError } from "@/lib/api/errors";
import { siteConfig } from "@/lib/config/site";
import {
  CHECKOUT_SESSION_EXPIRY_MARGIN_SECONDS,
  CHECKOUT_SESSION_TTL_MINUTES,
} from "../config";

export type CheckoutSessionInput = {
  orderId: string;
  orderNumber: number;
  email: string;
  total: number;
  currency: string;
  guestAccessToken: string | null;
  now: Date;
};

export type CreatedCheckoutSession = {
  sessionId: string;
  url: string;
};

/**
 * Provider-neutral view of a webhook event (DEC-035). No Stripe type leaves
 * this module; Checkout acts only on these fields.
 */
export type ProviderEvent = {
  id: string;
  type: string;
  orderId: string | null;
  sessionId: string | null;
  paymentIntentId: string | null;
  paymentStatus: string | null;
  amountTotal: number | null;
  currency: string | null;
};

/**
 * A webhook body failed signature verification. Deliberately not an `ApiError`
 * — the route maps it to a 400 itself — and it carries no details, so no part
 * of the provider's verification error can leak into a response or a log.
 */
export class WebhookSignatureError extends Error {
  constructor() {
    super("Invalid webhook signature.");
    this.name = "WebhookSignatureError";
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A value is trusted as an order id only when it has the UUID shape. */
function asUuidOrNull(value: string | null | undefined): string | null {
  return typeof value === "string" && UUID_PATTERN.test(value) ? value : null;
}

function readCheckoutSession(
  event: Stripe.Event,
): Stripe.Checkout.Session | null {
  if (!event.type.startsWith("checkout.session.")) {
    return null;
  }

  const object = event.data.object;
  return object.object === "checkout.session" ? object : null;
}

function toProviderEvent(event: Stripe.Event): ProviderEvent {
  const session = readCheckoutSession(event);

  if (session === null) {
    return {
      id: event.id,
      type: event.type,
      orderId: null,
      sessionId: null,
      paymentIntentId: null,
      paymentStatus: null,
      amountTotal: null,
      currency: null,
    };
  }

  const paymentIntent = session.payment_intent;
  const paymentIntentId =
    typeof paymentIntent === "string"
      ? paymentIntent
      : (paymentIntent?.id ?? null);

  return {
    id: event.id,
    type: event.type,
    orderId:
      asUuidOrNull(session.client_reference_id) ??
      asUuidOrNull(session.metadata?.orderId),
    sessionId: session.id,
    paymentIntentId,
    paymentStatus: session.payment_status,
    amountTotal: session.amount_total,
    currency:
      session.currency === null ? null : session.currency.toLowerCase(),
  };
}

/**
 * Verify a raw webhook body against its `stripe-signature` header (DEC-035).
 *
 * The body must be the exact raw string received — verification is performed
 * on those bytes, before any JSON parsing. `Stripe.webhooks` is a static
 * helper that needs no API key, so verification depends only on
 * `STRIPE_WEBHOOK_SECRET` (read at call time); a missing secret is a server
 * misconfiguration and therefore a `PaymentProviderError`, never a signature
 * error. Nothing here logs or echoes the body, header, secret, or ids.
 */
export function verifyWebhookEvent(
  rawBody: string,
  signatureHeader: string | null,
): ProviderEvent {
  if (signatureHeader === null || signatureHeader === "") {
    throw new WebhookSignatureError();
  }

  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) {
    throw new PaymentProviderError();
  }

  let event: Stripe.Event;
  try {
    event = Stripe.webhooks.constructEvent(rawBody, signatureHeader, secret);
  } catch {
    // The SDK's text is never surfaced; every verification failure is generic.
    throw new WebhookSignatureError();
  }

  return toProviderEvent(event);
}

let stripeClient: Stripe | null = null;

function getClient(): Stripe {
  // Read the key at call time (never at import) so a missing secret is a
  // provider error on use, not a module-load crash. Checked before the cached
  // client so a missing key always fails closed.
  const secretKey = process.env.STRIPE_SECRET_KEY;
  if (!secretKey) {
    throw new PaymentProviderError();
  }

  if (stripeClient === null) {
    stripeClient = new Stripe(secretKey);
  }
  return stripeClient;
}

function buildSuccessUrl(
  orderNumber: number,
  guestAccessToken: string | null,
): string {
  const base = `${siteConfig.url}/checkout/success?order=${orderNumber}`;
  return guestAccessToken === null
    ? base
    : `${base}&token=${guestAccessToken}`;
}

/**
 * Pure: the Checkout Session create parameters for an order (DEC-031).
 *
 * `allowed_payment_method_types` is the card-only restriction in the installed
 * SDK: stripe@23.1.0 no longer types `payment_method_types` on
 * `SessionCreateParams`, and `allowed_payment_method_types` filters the
 * dynamically computed methods down to the given list.
 *
 * `expires_at` is `now` + the TTL + the margin, in Unix seconds. The margin
 * keeps the requested lifetime above the provider's 30-minute minimum despite
 * latency and clock skew.
 *
 * Shipping and billing collection are intentionally absent: our own form
 * collects shipping and Stripe collects card/billing (DEC-031). Success and
 * cancel URLs never contain the provider session id.
 */
export function buildCheckoutSessionParams(
  input: CheckoutSessionInput,
): Stripe.Checkout.SessionCreateParams {
  return {
    mode: "payment",
    allowed_payment_method_types: ["card"],
    customer_email: input.email,
    client_reference_id: input.orderId,
    metadata: {
      orderId: input.orderId,
      orderNumber: String(input.orderNumber),
    },
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: input.currency.toLowerCase(),
          unit_amount: input.total,
          product_data: {
            name: `Order ORD-${input.orderNumber}`,
          },
        },
      },
    ],
    expires_at:
      Math.floor(input.now.getTime() / 1000) +
      CHECKOUT_SESSION_TTL_MINUTES * 60 +
      CHECKOUT_SESSION_EXPIRY_MARGIN_SECONDS,
    success_url: buildSuccessUrl(input.orderNumber, input.guestAccessToken),
    cancel_url: `${siteConfig.url}/checkout/cancel`,
  };
}

function logProviderFailure(message: string, error: unknown): void {
  if (error instanceof Error) {
    const type =
      "type" in error && typeof error.type === "string"
        ? error.type
        : error.name;
    const code =
      "code" in error && typeof error.code === "string"
        ? error.code
        : undefined;

    console.error(
      message,
      code === undefined ? { type } : { type, code },
    );
    return;
  }

  console.error(message, { type: typeof error });
}

/**
 * Create a hosted Checkout Session for a pending order. Stripe is called
 * outside any database transaction (checkout-flow.md T2), with a per-order
 * idempotency key so a retried request cannot create two sessions.
 */
export async function createCheckoutSession(
  input: CheckoutSessionInput,
): Promise<CreatedCheckoutSession> {
  const params = buildCheckoutSessionParams(input);

  try {
    const session = await getClient().checkout.sessions.create(params, {
      idempotencyKey: `checkout-session:${input.orderId}`,
    });

    if (session.url === null) {
      throw new PaymentProviderError();
    }

    return { sessionId: session.id, url: session.url };
  } catch (error) {
    if (error instanceof PaymentProviderError) {
      throw error;
    }

    logProviderFailure("Stripe checkout session creation failed.", error);
    throw new PaymentProviderError();
  }
}

type SessionState = "open" | "expired" | "completed";

function classifySessionState(
  status: Stripe.Checkout.Session["status"],
): SessionState {
  if (status === "complete") {
    return "completed";
  }
  if (status === "expired") {
    return "expired";
  }
  if (status === "open") {
    return "open";
  }
  // Installed types allow `null` and other unrecognized strings (v23.1.0).
  throw new PaymentProviderError();
}

async function retrieveSessionState(sessionId: string): Promise<SessionState> {
  const session = await getClient().checkout.sessions.retrieve(sessionId);
  return classifySessionState(session.status);
}

/**
 * Expire a Checkout Session so a pending order can be superseded (DEC-037).
 *
 * Stripe is asked first: a session already `complete` is reported as
 * `"completed"` and the caller must change nothing, because money may be in
 * flight. Only an `open` (or already `expired`) session can be superseded.
 *
 * If the expire call fails, the session is re-read once and classified again:
 * a concurrent request may have expired or completed it. A state that is
 * still `open` (or unrecognized) after that second read is a provider error.
 *
 * Logging mirrors `createCheckoutSession`: only the error type/code, never the
 * provider message, parameters, or the session id.
 */
export async function expireCheckoutSession(
  sessionId: string,
): Promise<"expired" | "completed"> {
  let state: SessionState;
  try {
    state = await retrieveSessionState(sessionId);
  } catch (error) {
    if (!(error instanceof PaymentProviderError)) {
      logProviderFailure("Stripe checkout session retrieval failed.", error);
    }
    throw new PaymentProviderError();
  }

  if (state === "completed") {
    return "completed";
  }
  if (state === "expired") {
    return "expired";
  }

  try {
    await getClient().checkout.sessions.expire(sessionId);
    return "expired";
  } catch (expireError) {
    let afterExpire: SessionState;
    try {
      afterExpire = await retrieveSessionState(sessionId);
    } catch (retrieveError) {
      if (!(retrieveError instanceof PaymentProviderError)) {
        logProviderFailure(
          "Stripe checkout session retrieval failed.",
          retrieveError,
        );
      }
      throw new PaymentProviderError();
    }

    if (afterExpire === "completed") {
      return "completed";
    }
    if (afterExpire === "expired") {
      return "expired";
    }

    logProviderFailure("Stripe checkout session expiry failed.", expireError);
    throw new PaymentProviderError();
  }
}
