Decisions Log — Commerce-Core

Real decisions only, logged when made — not aspirations. Each entry: what we
chose, what we didn't, and why. Short is fine.

Format:

DEC-XXX: Decision title


Date: YYYY-MM-DD
Context: what problem/requirement forced this decision
Chosen: what we went with
Rejected alternatives: what else we considered, and why not
Implications: what this makes easier, what it makes harder, and what
has to happen first if this decision is ever revisited
Status: proposed / accepted / superseded (link if superseded)


IDs are permanent once assigned — never renumbered or reused, even if a
decision is later superseded. Reference other entries by ID (e.g. "See
DEC-002"), not by date or title, so references stay valid if wording changes.


DEC-001: Global/generic market, not region-specific


Date: 2026-07-06
Context: Needed to know whether V1 requires non-Stripe payment rails
(e.g. bKash, SSLCommerz for Bangladesh) to decide if payment abstraction
is a real requirement.
Chosen: Target market for V1 is global/generic. No region-specific
payment rail assumed.
Rejected alternatives: Bangladesh-specific targeting (would have made
multi-provider payment support a concrete Core requirement).
Implications: No BD-specific payment rail support (bKash, Nagad,
SSLCommerz) in V1. If a Bangladeshi client is onboarded later, this
decision — and DEC-002 — must be revisited before that client can go
live. Do not market this as BD-market-ready until then.
Status: accepted



DEC-002: Single payment provider, isolated not pluggable


Date: 2026-07-06
Context: Constitution's YAGNI principle flagged "payment abstraction
layer for future providers" as premature — no concrete second-provider
requirement exists given DEC-001.
Chosen: Stripe only for V1. All Stripe SDK calls isolated in a single
service module (paymentService.ts). This is separation of concerns, not
a multi-provider interface/abstraction.
Rejected alternatives: (a) Provider-agnostic interface with pluggable
implementations — rejected as premature abstraction with no current
requirement. (b) Stripe calls scattered across the codebase — rejected as
poor separation of concerns regardless of provider count.
Implications: Checkout and order flows depend directly on Stripe's
API and webhook contract. Webhook handling is built around Stripe's event
format and signature verification specifically, not a generic scheme.
paymentService.ts is independently mockable/testable, which is the
actual benefit of isolating it. Adding a second provider later means
refactoring paymentService.ts and its call sites — not just plugging in
a new implementation behind an existing interface. That refactor cost is
the deliberate trade-off of isolation over pluggability.
Status: accepted



DEC-003: Attribute-based product catalog


Date: 2026-07-06
Context: Project goal is a reusable commerce foundation across client
verticals, not a single-category (fashion) store. A hardcoded
size/color variant model doesn't serve other product types.
Chosen: Attribute-based product/variant model, generic enough to
support multiple verticals without a schema rewrite.
Rejected alternatives: Fashion-specific hardcoded attributes
(size/color) — rejected as it contradicts the stated reusability goal,
which is now a concrete requirement, not a hypothetical one.
Implications: Higher upfront schema and query complexity than a fixed
size/color model. Admin product-creation UI must handle dynamic
attributes rather than fixed fields — more upfront UI work in Phase A/D.
In exchange, adding a second product vertical later needs new attribute
definitions, not a schema rewrite — which is the reason this cost was
accepted now rather than deferred.
Status: accepted



DEC-004: SEO retained in Core Release, not deferred


Date: 2026-07-06
Context: Initially proposed moving sitemap/structured data/metadata to
a post-Core enhancement phase to protect timeline.
Chosen: Basic SEO (metadata, sitemap.xml, robots.txt, canonical URLs,
product JSON-LD) stays in Core (Phase B). Cost is low and bounded
(templated Next.js conventions), unlike open-ended features like coupons.
Rejected alternatives: Deferring SEO to Enhancement Backlog — rejected
because SEO is a stated reason SSR/Next.js was chosen; shipping without it
undercuts the project's own rationale.
Implications: Adds sitemap.ts, robots.ts, generateMetadata, and JSON-LD
work inside Phase B, before Commerce (Phase C) begins. Product and
category URL structure needs to be settled early — retrofitting canonical
URLs after content structure changes is more disruptive than deciding it
upfront.
Status: accepted



DEC-005: Core Release / Enhancement Backlog phase split


Date: 2026-07-06
Context: Full V1 feature list (catalog, search, cart, checkout,
orders, admin, coupons, analytics, SEO, CI/CD, etc.) was unrealistic for
a solo developer at ~5-10 hrs/week alongside coursework.
Chosen: Split into Phases A-D (Core Release: Foundation, Storefront,
Commerce, Admin) that must ship as a complete, deployable store first,
followed by an Enhancement Backlog (coupons, wishlist, basic analytics,
homepage config, advanced filtering, media UI). Nothing removed from
scope — only sequenced. Full detail in scope.md.
Rejected alternatives: (a) Building full scope in parallel/"one shot"
— rejected as contradicting CLAUDE.md's incremental-development rule and
increasing risk of shipping unverified, poorly-understood code. (b)
Permanently cutting features to Version 2 — rejected; nothing here is
abandoned, only reordered.
Implications: Coupons, wishlist, and analytics are unavailable until
after Phase D ships — no promotions capability at initial launch. The
demoable/portfolio-ready milestone is the end of Phase D, not after every
feature exists. Requires actively resisting the pull to start Enhancement
Backlog items mid-Core-phase just because they look quick in the moment.
Status: accepted