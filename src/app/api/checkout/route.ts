import { handle } from "@/lib/api/handler";
import { json } from "@/lib/api/responses";
import { parseBody } from "@/lib/api/validation";
import { enforceRateLimit } from "@/lib/rate-limit";
import { resolveCartRequest } from "@/modules/cart/cart-session";
import { startCheckout } from "@/modules/checkout/services/checkout-service";
import { checkoutInputSchema } from "@/modules/checkout/validation";

/**
 * POST /api/checkout (DEC-031, DEC-036) — thin adapter over Checkout's
 * `startCheckout`. Guest checkout is supported, so nothing here authenticates;
 * the service resolves ownership from the cart identity.
 *
 * A guest cart is never created here (`createGuestToken: false`): checkout
 * operates on the cart the request already owns. The guest cookie is cleared
 * only by the success path, and only when `resolveCartRequest` says it is
 * stale.
 */
export const POST = handle(async (request) => {
  await enforceRateLimit(request, "checkout");
  const input = await parseBody(request, checkoutInputSchema);
  const { identity, setCookie } = await resolveCartRequest(request, {
    createGuestToken: false,
  });

  const result = await startCheckout(identity, input);

  const headers: Record<string, string> = { "Cache-Control": "no-store" };
  if (setCookie !== null) {
    headers["Set-Cookie"] = setCookie;
  }
  return json(result, { headers });
});
