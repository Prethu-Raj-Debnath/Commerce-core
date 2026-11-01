/**
 * Request-scoped cart identity helpers for Route Handlers (DEC-033, DEC-036).
 *
 * Deliberately avoids `next/headers`: the guest cookie is read from the
 * incoming `Request` and emitted as a `Set-Cookie` string, so handlers stay
 * plain functions that tests can call directly. Tokens and hashes are never
 * logged here.
 */
import { getSession } from "@/lib/auth/server";
import {
  GUEST_CART_COOKIE_MAX_AGE_SECONDS,
  GUEST_CART_COOKIE_NAME,
  generateGuestToken,
  hashGuestToken,
  isValidGuestToken,
} from "@/modules/cart/guest-token";
import type { CartIdentity } from "@/modules/cart/services/cart-service";

function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get("cookie");
  if (!header) {
    return null;
  }

  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator === -1) {
      continue;
    }
    if (part.slice(0, separator).trim() === name) {
      return part.slice(separator + 1).trim();
    }
  }

  return null;
}

function hasGuestCartCookie(request: Request): boolean {
  return readCookie(request, GUEST_CART_COOKIE_NAME) !== null;
}

function cookieAttributes(maxAge: number): string {
  const attributes = [
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAge}`,
  ];
  if (process.env.NODE_ENV === "production") {
    attributes.push("Secure");
  }
  return attributes.join("; ");
}

/**
 * The guest cart hash carried by the request, or null. A malformed value is
 * treated as absent; a valid one is hashed exactly like the service stores it.
 */
export function getGuestTokenHashFromRequest(request: Request): string | null {
  const value = readCookie(request, GUEST_CART_COOKIE_NAME);
  return value !== null && isValidGuestToken(value)
    ? hashGuestToken(value)
    : null;
}

export function buildGuestCartCookie(token: string): string {
  return `${GUEST_CART_COOKIE_NAME}=${token}; ${cookieAttributes(
    GUEST_CART_COOKIE_MAX_AGE_SECONDS,
  )}`;
}

export function buildClearGuestCartCookie(): string {
  return `${GUEST_CART_COOKIE_NAME}=; ${cookieAttributes(0)}`;
}

/**
 * Resolve the cart identity a cart request acts on.
 *
 * A missing session is normal (guests) and must never produce a 401. A
 * signed-in request that carried any guest cookie gets the clear cookie: the
 * service merges that guest cart, so the cookie is no longer needed.
 */
export async function resolveCartRequest(
  request: Request,
  options: { createGuestToken: boolean },
): Promise<{ identity: CartIdentity; setCookie: string | null }> {
  const session = await getSession();
  const userId = session?.user.id ?? null;
  const guestTokenHash = getGuestTokenHashFromRequest(request);

  if (userId !== null) {
    return {
      identity: { userId, guestTokenHash },
      setCookie: hasGuestCartCookie(request)
        ? buildClearGuestCartCookie()
        : null,
    };
  }

  if (guestTokenHash !== null) {
    return { identity: { userId: null, guestTokenHash }, setCookie: null };
  }

  if (options.createGuestToken) {
    const { token, tokenHash } = generateGuestToken();
    return {
      identity: { userId: null, guestTokenHash: tokenHash },
      setCookie: buildGuestCartCookie(token),
    };
  }

  return {
    identity: { userId: null, guestTokenHash: null },
    setCookie: null,
  };
}
