# Modules

This document defines Commerce-Core's business domains — what each part of
the system is responsible for, what it owns, and what it depends on. No
database tables, no API routes, no method signatures. Those are constrained
by this document, not the other way around.

A module here is a responsibility boundary, not necessarily a folder,
service, or table. How it's physically organized in code is a later
decision (backend architecture / folder structure), once this is stable.

**Dependency legend:** "Depends on" means *this module actively calls into
the other module's interface to do its own job* — not "is related to" or
"is used afterward." Where one module coordinates several others (Checkout,
Admin), the coordinated modules do not depend on each other or on the
orchestrator — the orchestrator depends on them. Get this backwards and the
architecture is wrong, not just the wording.

---

## Authentication & Access

**Purpose:** Verify identity and enforce access control across the system.

**Responsibilities:**
- Identity verification and session/token issuance
- Role-based authorization policy (Guest / Customer / Admin)
- Credential recovery (password reset)

**Owns:** Accounts, credentials, sessions/tokens, roles

**Depends on:** Nothing — foundational module.

---

## Catalog

**Purpose:** Define what can be sold, and let it be found.

**Responsibilities:**
- Product lifecycle management (create, edit, publish/unpublish)
- Maintain product metadata, variants, and attributes (attribute-based per DEC-003)
- Organize products into categories and collections
- Expose products for customer browsing, search, and filtering
- Manage product images via Cloudinary
- Provide PostgreSQL Full-Text Search for keyword product search (V1)

**Owns:** Products, variants, attributes, categories, collections, product image references

**Depends on:** Authentication & Access (to authorize admin write actions)

**Note:** Search/browsing is treated as a *capability* of Catalog for V1,
not a separate module — it owns no data of its own and has no
responsibility Catalog doesn't already have. PostgreSQL Full-Text Search
covers V1 search requirements. It should split into its own module only
when a concrete trigger exists: introducing a dedicated search engine
(Version 2), at which point it genuinely owns something (an index) that
Catalog doesn't.

**Note on Collections:** Collections are curated, manually ordered groups of
products (DEC-044, DEC-045, DEC-046) owned entirely by Catalog. Unlike the
hierarchical taxonomy of categories (where published products require ≥1 category,
DEC-019), collections are optional marketing groupings that support custom
manual sort order (`sort_order`), storefront listing filters (`collectionSlug`),
and dedicated browsing pages (`/collections`, `/collections/[slug]`).

---

## Inventory

**Purpose:** Track how much of each variant is available to sell.

**Responsibilities:**
- Track stock per variant
- Validate and decrement stock at checkout (not at add-to-cart — see PRD Business Rules)
- Flag low-stock / out-of-stock

**Owns:** Stock levels per variant

**Depends on:** Nothing — validates against variant IDs it's given, does
not itself call Catalog.

Inventory also exposes transaction-aware `reserveStock`/`releaseStock` that Checkout calls inside its own transaction (DEC-032, `checkout-flow.md`).

**Status in Phase C:** Inventory reservation (`reserveStock`/`releaseStock`) is implemented and used by Checkout.

---

## Cart

**Purpose:** Hold a customer's or guest's intended purchase before checkout.

**Responsibilities:**
- Line-item management (add/remove/update quantity)
- DB-backed carts for guests and customers: guests are identified by a random token in an
  httpOnly cookie; customer carts persist across devices; a guest cart merges into the
  customer cart on sign-in
- Running price total (pre-tax, pre-shipping), computed live from current variant prices
  and never stored on cart rows

**Owns:** Cart, cart items

**Depends on:** Catalog (product/variant data and pricing to display and total)

**Note:** Cart intentionally does not hard-validate inventory — that
enforcement belongs to Checkout, per the Business Rule that inventory is
validated at checkout, not at add-to-cart.

**Status in Phase C:** Implemented — guest and customer carts, line-item mutations, and live totals.

---

## Checkout

**Purpose:** Convert a cart into a confirmed, paid order. The system's
primary orchestrator — owns no data itself, exists to coordinate the
modules that do.

**Responsibilities:**
- Collect email and shipping details; Stripe-hosted Checkout collects card and billing
  information, and no billing address is stored (DEC-031)
- Apply the configurable flat-rate shipping cost (V1 — no separate Shipping module)
- Validate inventory at the point of purchase
- Coordinate payment and react to its outcome
- Trigger order creation and confirmation notification

**Owns:** Nothing. Shipping logic lives here inline for V1 as a
configurable flat rate — extracted into its own module only when shipping
complexity (multiple methods, carrier integration, real-time rates)
justifies it.

**Depends on:** Cart (read), Inventory (validate + decrement), Payments
(initiate + receive outcome), Orders (create), Notifications (trigger
confirmation). *(Promotions, once built — see below.)*

The order state machine, transaction boundaries, and lock ordering are documented in
`docs/architecture/checkout-flow.md`.

**Status in Phase C:** Implemented.

---

## Payments

**Purpose:** Handle money movement, isolated from every other concern (per DEC-002).

**Responsibilities:**
- Create a Stripe checkout/payment session
- Verify and process Stripe webhooks
- Report payment success/failure back to its caller

**Owns:** Payment records (transaction id, status, provider reference), including the
processed Stripe event ledger (`stripe_events`) used for webhook idempotency (DEC-035)

**Depends on:** Nothing — deliberately isolated so it's independently
testable and so a second provider's cost is contained to this module (see
DEC-002 implications). Only ever called by Checkout.

**Status in Phase C:** Implemented.

---

## Orders

**Purpose:** Represent a confirmed, immutable record of a completed purchase.

**Responsibilities:**
- Store purchased items and their prices at time of purchase
- Store the shipping/billing info used for that order
- Track order status (pending → paid → shipped → delivered / cancelled)
- Serve order history to whoever is authorized to read it
- Decide whether a guest order is eligible for a replacement link (DEC-054);
  the route handler, not Orders, sends it

**Owns:** Orders, order items

**Depends on:** Nothing. Orders is a passive data owner — written to by
Checkout (which has already validated everything against Cart, Inventory,
Payments, and Customers before calling it), and read by Customers and
Admin. It does not call out to any other module itself.

**Status in Phase C:** Implemented.

---

## Customers

**Purpose:** Represent people who buy — distinct from Authentication, which
proves *who* someone is, not what they've bought or saved.

**Responsibilities:**
- Store profile information and saved addresses
- Provide the link point for order history and (later) wishlist

**Owns:** Customer profiles, addresses

**Depends on:** Authentication & Access

**Status in Phase C:** Not implemented — customer profiles and saved addresses remain out of scope for this phase.

---

## Admin

**Purpose:** Give store operators a single place to manage the store. The
system's second orchestrator — authorizes and coordinates other modules'
write operations, owns nothing itself.

**Responsibilities:**
- Expose management operations over Catalog, Inventory, Orders, and Customers to authorized admins
- Present a basic operational overview

**Owns:** Nothing.

**Depends on:** Authentication & Access, Catalog, Inventory, Orders, Customers, Content

---

## Content *(Enhancement Backlog — DEC-047)*

**Purpose:** Manage editorial and merchandised storefront presentation (hero banner and featured collections).

**Responsibilities:**
- Maintain singleton hero copy (heading, subheading, CTA button)
- Curate featured collection references and ordering for storefront display
- Serve aggregated homepage storefront content with fallback defaults

**Owns:** `homepage_content`, `homepage_featured_collections`

**Depends on:** Catalog (reads collections and purchasable products through Catalog's existing services only; never writes to Catalog)

**Called by:** Storefront Home Page (reads), Admin (orchestrates writes)

---

## Promotions *(Enhancement Backlog — not built until after Core Release)*

**Purpose:** Apply discounts to an order in progress.

**Responsibilities:** Coupon validation, percentage/fixed discount
calculation, expiry and usage-limit enforcement.

**Owns:** Coupons

**Depends on:** Catalog (to check excluded products, if that rule exists)

**Called by:** Checkout, once built — Checkout will gain a dependency on
Promotions at that point.

**Status:** Deferred per `scope.md`. Modeled now so Checkout isn't
accidentally designed in a way that makes adding it later awkward — see the
Business Rule that coupons can't be applied after order completion, which
is naturally satisfied since Checkout only calls Promotions before an
order exists, never after.

---

## Notifications

**Purpose:** Tell customers what happened to their order.

**Responsibilities:** Send order confirmation and guest order-link emails via
Resend (V1). Shipping updates and marketing email are Version 2.

**Owns:** Nothing persistent in V1.

**Depends on:** Nothing — receives the data it needs as input from its
caller. Called by Checkout after order confirmation and by the order-link
route handler for guest recovery (DEC-054).

**External service:** Resend transactional email API, isolated in a
dedicated service module (`emailService.ts`). Follows the same isolation
pattern as Payments (DEC-002) — single provider, no abstraction layer.

**Status in Phase C:** Implemented; the order confirmation email is sent after the paid transition commits.

---

## Cross-Cutting Concerns

These aren't modules — none of them own business data or represent a
domain responsibility. They cut across every module above. This section
says *where each conceptually lives*; *how* each is implemented
(middleware, specific libraries, infrastructure) is a backend document
decision, deferred until that phase.

- **Authorization enforcement** happens at every module's boundary (each
  module checks the caller's permission before acting), but the *policy* —
  what role can do what — lives in Authentication & Access. Modules consume
  that policy; they don't define their own.
- **Input validation** is each module's own responsibility for its own
  inputs — not centralized. A shared validation *mechanism* (e.g. a schema
  library) may be reused everywhere, but the rules themselves belong to the
  module that owns the data being validated.
- **Business-rule enforcement that spans modules** (e.g. "coupons can't
  apply after order completion") belongs to whichever module is positioned
  to naturally enforce it by the shape of its calls — here, that's
  Checkout, not a separate rules engine.
- **Logging** is cross-cutting infrastructure, not owned by any domain
  module. Every module logs its own significant actions through a shared
  mechanism.
- **Rate limiting** is cross-cutting infrastructure applied at the public
  mutation boundary (route handlers) per client IP, not a domain
  responsibility; the shared mechanism lives in `src/lib/rate-limit` (DEC-056).
- **Configuration** lives outside the domain layer entirely — an
  infrastructure concern, not a business one.
- **Error handling** has two layers: each module defines its own domain
  errors (e.g. Inventory's out-of-stock error); translating those into
  API-facing responses is a shared, cross-cutting concern.
- **Idempotency** (Stripe webhook delivery, payment confirmation) is
  enforced by claiming the provider event id in the same transaction as the
  order/payment/stock change (Checkout's webhook transaction, DEC-035), not in
  order creation; the processed-event ledger (`stripe_events`) is owned by
  Payments and claimed through its interface, so duplicates are rejected before
  any state mutation runs.

---

## Module Dependency Summary

```
Authentication & Access ← (foundational; consumed by Catalog, Customers, Admin)

Catalog        depends on: Authentication & Access
Inventory      depends on: nothing
Cart           depends on: Catalog
Payments       depends on: nothing (isolated by design — DEC-002)
Orders         depends on: nothing (passive data owner)
Customers      depends on: Authentication & Access
Notifications  depends on: nothing (receives data from its caller; wraps Resend)
Content        depends on: Catalog (reads via existing services)

Checkout (orchestrator) depends on:
  Cart, Inventory, Payments, Orders, Notifications
  [+ Promotions, once built]
  — Shipping is inline (flat rate, not a separate module)

Admin (orchestrator) depends on:
  Authentication & Access, Catalog, Inventory, Orders, Customers, Content

Promotions (deferred) depends on: Catalog
  — called by: Checkout, once built
```

Notice the shape: two orchestrators (Checkout, Admin) with several outgoing
dependencies each, and everything else comparatively passive — owning data,
doing one job, calling almost nothing. That asymmetry is intentional and
worth checking against your own intuition for the system before it's
frozen.

**Resolved (DEC-048):** Admin analytics are read-only aggregate queries over
Catalog, Orders, Authentication/Customers, and Inventory. Admin still owns no
tables and adds no analytics state, cache, or rollup store — it remains a pure
orchestration/read layer. Revisit only if a concrete requirement (for
example, historical trends or cross-instance caching) demands owned data.