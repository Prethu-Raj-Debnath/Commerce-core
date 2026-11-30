import { z } from "zod";

import { BadRequestError, NotFoundError } from "@/lib/api/errors";
import { handle } from "@/lib/api/handler";
import { json } from "@/lib/api/responses";
import { parseBody } from "@/lib/api/validation";
import { enforceRateLimit } from "@/lib/rate-limit";
import { resolveCartRequest } from "@/modules/cart/cart-session";
import * as cartService from "@/modules/cart/services/cart-service";
import { updateCartItemSchema } from "@/modules/cart/validation";

type Context = { params: Promise<{ variantId: string }> };

const uuid = z.uuid();

export const PATCH = handle<Context>(async (request, context) => {
  await enforceRateLimit(request, "cartWrite");
  const { variantId } = await context.params;
  if (!uuid.safeParse(variantId).success) {
    throw new BadRequestError("Invalid variant id.");
  }

  const input = await parseBody(request, updateCartItemSchema);
  const { identity, setCookie } = await resolveCartRequest(request, {
    createGuestToken: false,
  });

  if (identity.userId === null && identity.guestTokenHash === null) {
    throw new NotFoundError("Cart item not found.");
  }

  const view = await cartService.setItemQuantity(
    identity,
    variantId,
    input.quantity,
  );

  const headers: Record<string, string> = { "Cache-Control": "no-store" };
  if (setCookie !== null) {
    headers["Set-Cookie"] = setCookie;
  }
  return json(view, { headers });
});

export const DELETE = handle<Context>(async (request, context) => {
  await enforceRateLimit(request, "cartWrite");
  const { variantId } = await context.params;
  if (!uuid.safeParse(variantId).success) {
    throw new BadRequestError("Invalid variant id.");
  }

  const { identity, setCookie } = await resolveCartRequest(request, {
    createGuestToken: false,
  });

  const view =
    identity.userId === null && identity.guestTokenHash === null
      ? await cartService.getCart(identity)
      : await cartService.removeItem(identity, variantId);

  const headers: Record<string, string> = { "Cache-Control": "no-store" };
  if (setCookie !== null) {
    headers["Set-Cookie"] = setCookie;
  }
  return json(view, { headers });
});
