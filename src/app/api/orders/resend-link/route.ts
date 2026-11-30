import { after } from "next/server";

import { handle } from "@/lib/api/handler";
import { json } from "@/lib/api/responses";
import { siteConfig } from "@/lib/config/site";
import { db } from "@/lib/db/client";
import { enforceRateLimit } from "@/lib/rate-limit";
import { sendOrderLinkEmail } from "@/modules/notifications/services/email-service";
import {
  ORDER_LOOKUP_GENERIC_MESSAGE,
  orderLookupSchema,
  type OrderLookupInput,
} from "@/modules/orders/lookup";
import { requestOrderLinkResend } from "@/modules/orders/services/order-service";

/**
 * POST /api/orders/resend-link (DEC-054) — thin adapter over Orders'
 * `requestOrderLinkResend`, with Notifications invoked by this orchestrating
 * layer (Orders must not call Notifications).
 *
 * The response is deliberately identical for every input: a match, a
 * non-match, and a malformed body all return the same generic message with
 * 200. Email delivery is scheduled via `after()` (SEC-005) so the Resend API
 * round-trip cannot be used as a response-timing enumeration oracle.
 */
export const POST = handle(async (request) => {
  await enforceRateLimit(request, "orderLookup");
  const input = await readLookupInput(request);

  if (input !== null) {
    const match = await requestOrderLinkResend(db, input);

    if (match !== null) {
      const orderUrl = `${siteConfig.url}/orders/${match.orderNumber}?token=${match.accessToken}`;
      const task = () =>
        sendOrderLinkEmail({
          orderNumber: match.orderNumber,
          email: match.email,
          orderUrl,
        });

      try {
        after(task);
      } catch {
        void task();
      }
    }
  }

  return json(
    { message: ORDER_LOOKUP_GENERIC_MESSAGE },
    { headers: { "Cache-Control": "no-store" } },
  );
});

/**
 * Invalid JSON or invalid fields are treated exactly like a non-match. A 400
 * envelope would itself be a distinguishable response shape, which the
 * uniform-message rule forbids.
 */
async function readLookupInput(
  request: Request,
): Promise<OrderLookupInput | null> {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return null;
  }

  const parsed = orderLookupSchema.safeParse(payload);
  return parsed.success ? parsed.data : null;
}
