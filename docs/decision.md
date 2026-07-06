Decisions Log — Commerce-Core

Real decisions only, logged when made — not aspirations. Each entry: what we
chose, what we didn't, and why. Short is fine.

Format:

[Date] Decision title


Context: what problem/requirement forced this decision
Chosen: what we went with
Rejected alternatives: what else we considered, and why not
Status: proposed / accepted / superseded (link if superseded)



[2026-07-06] Global/generic market, not region-specific


Context: Needed to know whether V1 requires non-Stripe payment rails
(e.g. bKash, SSLCommerz for Bangladesh) to decide if payment abstraction
is a real requirement.
Chosen: Target market for V1 is global/generic. No region-specific
payment rail assumed.
Rejected alternatives: Bangladesh-specific targeting (would have made
multi-provider payment support a concrete Core requirement).
Status: accepted



[2026-07-06] Single payment provider, isolated not pluggable


Context: Constitution's YAGNI principle flagged "payment abstraction
layer for future providers" as premature — no concrete second-provider
requirement exists given the global/generic market decision above.
Chosen: Stripe only for V1. All Stripe SDK calls isolated in a single
service module (paymentService.ts). This is separation of concerns, not
a multi-provider interface/abstraction.
Rejected alternatives: (a) Provider-agnostic interface with pluggable
implementations — rejected as premature abstraction with no current
requirement. (b) Stripe calls scattered across the codebase — rejected as
poor separation of concerns regardless of provider count.
Status: accepted



[2026-07-06] Attribute-based product catalog


Context: Project goal is a reusable commerce foundation across client
verticals, not a single-category (fashion) store. A hardcoded
size/color variant model doesn't serve other product types.
Chosen: Attribute-based product/variant model, generic enough to
support multiple verticals without a schema rewrite.
Rejected alternatives: Fashion-specific hardcoded attributes
(size/color) — rejected as it contradicts the stated reusability goal,
which is now a concrete requirement, not a hypothetical one.
Status: accepted



[2026-07-06] SEO retained in Core Release, not deferred


Context: Initially proposed moving sitemap/structured data/metadata to
a post-Core enhancement phase to protect timeline.
Chosen: Basic SEO (metadata, sitemap.xml, robots.txt, canonical URLs,
product JSON-LD) stays in Core (Phase B). Cost is low and bounded
(templated Next.js conventions), unlike open-ended features like coupons.
Rejected alternatives: Deferring SEO to Enhancement Backlog — rejected
because SEO is a stated reason SSR/Next.js was chosen; shipping without it
undercuts the project's own rationale.
Status: accepted



[2026-07-06] Core Release / Enhancement Backlog phase split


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
Status: accepted