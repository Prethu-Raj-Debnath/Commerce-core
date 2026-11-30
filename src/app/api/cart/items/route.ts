import { handle } from "@/lib/api/handler";
import { json } from "@/lib/api/responses";
import { parseBody } from "@/lib/api/validation";
import { enforceRateLimit } from "@/lib/rate-limit";
import { resolveCartRequest } from "@/modules/cart/cart-session";
import * as cartService from "@/modules/cart/services/cart-service";
import { addCartItemSchema } from "@/modules/cart/validation";

export const POST = handle(async (request) => {
  await enforceRateLimit(request, "cartWrite");
  const input = await parseBody(request, addCartItemSchema);
  const { identity, setCookie } = await resolveCartRequest(request, {
    createGuestToken: true,
  });

  const view = await cartService.addItem(identity, input);

  const headers: Record<string, string> = { "Cache-Control": "no-store" };
  if (setCookie !== null) {
    headers["Set-Cookie"] = setCookie;
  }
  return json(view, { headers });
});
