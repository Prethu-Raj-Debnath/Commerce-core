/**
 * Payments module configuration (DEC-031, DEC-037).
 *
 * `CHECKOUT_SESSION_TTL_MINUTES` is the single definition of `SESSION_TTL`:
 * the lifetime requested from the provider and, later, the age threshold for
 * re-checkout of a pending order whose provider session id was never
 * persisted. Never duplicate it.
 *
 * The margin keeps `expires_at` above the provider's documented 30-minute
 * minimum despite request latency and clock skew between our host and
 * Stripe's (stripe@23.1.0: "anywhere from 30 minutes to 24 hours after
 * Checkout Session creation").
 */
export const CHECKOUT_SESSION_TTL_MINUTES = 30;

export const CHECKOUT_SESSION_EXPIRY_MARGIN_SECONDS = 60;
