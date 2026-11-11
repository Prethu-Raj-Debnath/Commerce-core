/**
 * Server-Component cart identity (DEC-030, DEC-036).
 *
 * The only module allowed to combine `next/headers` with cart identity for
 * pages. Reads never create anything: Server Components cannot set cookies, so
 * this never generates a token and never sets or clears a cookie. Tokens and
 * hashes are never logged.
 */
import { cookies } from "next/headers";

import { getSession } from "@/lib/auth/server";
import {
  GUEST_CART_COOKIE_NAME,
  hashGuestToken,
  isValidGuestToken,
} from "@/modules/cart/guest-token";
import {
  getCartItemCount,
  type CartIdentity,
} from "@/modules/cart/services/cart-service";

export async function resolveCartIdentityForPage(): Promise<CartIdentity> {
  const [session, cookieStore] = await Promise.all([
    getSession(),
    cookies(),
  ]);

  const value = cookieStore.get(GUEST_CART_COOKIE_NAME)?.value;
  const guestTokenHash =
    value !== undefined && isValidGuestToken(value)
      ? hashGuestToken(value)
      : null;

  return {
    userId: session?.user.id ?? null,
    guestTokenHash,
  };
}

/**
 * Total item quantity for the current visitor, for page chrome (the header
 * badge). Read-only end to end: resolving the identity only reads the session
 * and the guest cookie, and the count never creates or merges a cart.
 */
export async function getCartItemCountForPage(): Promise<number> {
  return getCartItemCount(await resolveCartIdentityForPage());
}
