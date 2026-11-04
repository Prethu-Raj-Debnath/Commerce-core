import { handle } from "@/lib/api/handler";
import { errorResponse, json } from "@/lib/api/responses";
import {
  notifyOrderPaid,
  processPaymentEvent,
} from "@/modules/checkout/services/checkout-service";
import type { ProviderEvent } from "@/modules/payments/services/payment-service";
import {
  verifyWebhookEvent,
  WebhookSignatureError,
} from "@/modules/payments/services/payment-service";

/**
 * POST /api/webhooks/stripe (DEC-035, DEC-036) — provider-authenticated
 * webhook endpoint. Deliberately public: the Stripe signature, not a session,
 * is the credential.
 *
 * The body is read as the exact raw string and verified before any parsing;
 * `parseBody` must never touch this route. A failed signature is a 400 and
 * writes nothing. Any other error propagates to `handle()`, which maps an
 * unknown error to a 500 so the provider retries.
 *
 * Nothing about the event — id, order id, payload, or headers — is logged or
 * echoed. The response is always `{ received: true }` when the event was
 * accepted (processed, duplicate, or ignored).
 */
export const POST = handle(async (request) => {
  const rawBody = await request.text();
  const signatureHeader = request.headers.get("stripe-signature");

  let event: ProviderEvent;
  try {
    event = verifyWebhookEvent(rawBody, signatureHeader);
  } catch (error) {
    if (error instanceof WebhookSignatureError) {
      return errorResponse(400, "BAD_REQUEST", error.message);
    }
    throw error;
  }

  const result = await processPaymentEvent(event);

  // Awaited on purpose: serverless platforms can freeze the process as soon
  // as the response is sent. The email is best-effort and never changes the
  // response — `notifyOrderPaid` does not throw (DEC-010).
  if (result.outcome === "paid" && result.orderId !== null) {
    await notifyOrderPaid(result.orderId);
  }

  return json(
    { received: true },
    { headers: { "Cache-Control": "no-store" } },
  );
});
