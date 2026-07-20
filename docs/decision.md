# Decisions Log — Commerce-Core

Real decisions only, logged when made — not aspirations. Each entry: what we
chose, what we didn't, and why. Short is fine.

Format:

## DEC-XXX: Decision title
- **Date:** YYYY-MM-DD
- **Context:** what problem/requirement forced this decision
- **Chosen:** what we went with
- **Rejected alternatives:** what else we considered, and why not
- **Implications:** what this makes easier, what it makes harder, and what
  has to happen first if this decision is ever revisited
- **Status:** proposed / accepted / superseded (link if superseded)

IDs are permanent once assigned — never renumbered or reused, even if a
decision is later superseded. Reference other entries by ID (e.g. "See
DEC-002"), not by date or title, so references stay valid if wording changes.

---

## DEC-001: Global/generic market, not region-specific

- **Date:** 2026-07-06
- **Context:** Needed to know whether V1 requires non-Stripe payment rails
  (e.g. bKash, SSLCommerz for Bangladesh) to decide if payment abstraction
  is a real requirement.
- **Chosen:** Target market for V1 is global/generic. No region-specific
  payment rail assumed.
- **Rejected alternatives:** Bangladesh-specific targeting (would have made
  multi-provider payment support a concrete Core requirement).
- **Implications:** No BD-specific payment rail support (bKash, Nagad,
  SSLCommerz) in V1. If a Bangladeshi client is onboarded later, this
  decision — and DEC-002 — must be revisited before that client can go
  live. Do not market this as BD-market-ready until then.
- **Status:** accepted

---

## DEC-002: Single payment provider, isolated not pluggable

- **Date:** 2026-07-06
- **Context:** Constitution's YAGNI principle flagged "payment abstraction
  layer for future providers" as premature — no concrete second-provider
  requirement exists given DEC-001.
- **Chosen:** Stripe only for V1. All Stripe SDK calls isolated in a single
  service module (`paymentService.ts`). This is separation of concerns, not
  a multi-provider interface/abstraction.
- **Rejected alternatives:** (a) Provider-agnostic interface with pluggable
  implementations — rejected as premature abstraction with no current
  requirement. (b) Stripe calls scattered across the codebase — rejected as
  poor separation of concerns regardless of provider count.
- **Implications:** Checkout and order flows depend directly on Stripe's
  API and webhook contract. Webhook handling is built around Stripe's event
  format and signature verification specifically, not a generic scheme.
  `paymentService.ts` is independently mockable/testable, which is the
  actual benefit of isolating it. Adding a second provider later means
  refactoring `paymentService.ts` and its call sites — not just plugging in
  a new implementation behind an existing interface. That refactor cost is
  the deliberate trade-off of isolation over pluggability.
- **Status:** accepted

---

## DEC-003: Attribute-based product catalog

- **Date:** 2026-07-06
- **Context:** Project goal is a reusable commerce foundation across client
  verticals, not a single-category (fashion) store. A hardcoded
  size/color variant model doesn't serve other product types.
- **Chosen:** Attribute-based product/variant model, generic enough to
  support multiple verticals without a schema rewrite.
- **Rejected alternatives:** Fashion-specific hardcoded attributes
  (size/color) — rejected as it contradicts the stated reusability goal,
  which is now a concrete requirement, not a hypothetical one.
- **Implications:** Higher upfront schema and query complexity than a fixed
  size/color model. Admin product-creation UI must handle dynamic
  attributes rather than fixed fields — more upfront UI work in Phase A/D.
  In exchange, adding a second product vertical later needs new attribute
  definitions, not a schema rewrite — which is the reason this cost was
  accepted now rather than deferred.
- **Status:** accepted

---

## DEC-004: SEO retained in Core Release, not deferred

- **Date:** 2026-07-06
- **Context:** Initially proposed moving sitemap/structured data/metadata to
  a post-Core enhancement phase to protect timeline.
- **Chosen:** Basic SEO (metadata, sitemap.xml, robots.txt, canonical URLs,
  product JSON-LD) stays in Core (Phase B). Cost is low and bounded
  (templated Next.js conventions), unlike open-ended features like coupons.
- **Rejected alternatives:** Deferring SEO to Enhancement Backlog — rejected
  because SEO is a stated reason SSR/Next.js was chosen; shipping without it
  undercuts the project's own rationale.
- **Implications:** Adds sitemap.ts, robots.ts, generateMetadata, and JSON-LD
  work inside Phase B, before Commerce (Phase C) begins. Product and
  category URL structure needs to be settled early — retrofitting canonical
  URLs after content structure changes is more disruptive than deciding it
  upfront.
- **Status:** accepted

---

## DEC-005: Core Release / Enhancement Backlog phase split

- **Date:** 2026-07-06
- **Context:** Full V1 feature list (catalog, search, cart, checkout,
  orders, admin, coupons, analytics, SEO, CI/CD, etc.) was unrealistic for
  a solo developer at ~5-10 hrs/week alongside coursework.
- **Chosen:** Split into Phases A-D (Core Release: Foundation, Storefront,
  Commerce, Admin) that must ship as a complete, deployable store first,
  followed by an Enhancement Backlog (coupons, wishlist, basic analytics,
  homepage config, advanced filtering, media UI). Nothing removed from
  scope — only sequenced. Full detail in `scope.md`.
- **Rejected alternatives:** (a) Building full scope in parallel/"one shot"
  — rejected as contradicting CLAUDE.md's incremental-development rule and
  increasing risk of shipping unverified, poorly-understood code. (b)
  Permanently cutting features to Version 2 — rejected; nothing here is
  abandoned, only reordered.
- **Implications:** Coupons, wishlist, and analytics are unavailable until
  after Phase D ships — no promotions capability at initial launch. The
  demoable/portfolio-ready milestone is the end of Phase D, not after every
  feature exists. Requires actively resisting the pull to start Enhancement
  Backlog items mid-Core-phase just because they look quick in the moment.
- **Status:** accepted

---

## DEC-006: Modular monolith, not microservices or undifferentiated CRUD

- **Date:** 2026-07-07
- **Context:** `scope.md` already rules out microservices as a concrete
  Out of Scope item, but the *positive* choice — what the monolith's
  internal structure actually looks like — was never named as its own
  decision. Left implicit, it risks collapsing into an undifferentiated
  layered CRUD app with no real module boundaries, which is the thing
  `modules.md` exists to prevent.
- **Chosen:** A modular monolith — one deployable application, internally
  organized into explicit business modules (`modules.md`) with defined
  ownership and dependencies, enforced in code even though there's no
  network boundary between them.
- **Rejected alternatives:** (a) Microservices — rejected per `scope.md`;
  a single developer maintaining distributed infrastructure is cost with
  no corresponding benefit yet. (b) Plain layered CRUD (controllers →
  services → a shared database, no module boundaries) — rejected because
  it's what makes "products table, orders table, cart table" architecture
  happen by accident, the exact failure mode `modules.md` was written to
  avoid.
- **Implications:** Module boundaries must be maintained by discipline,
  not enforced by a network or process boundary — nothing stops one module
  from reaching directly into another's data if the codebase doesn't guard
  against it. In exchange, a module can be extracted into its own service
  later without a rewrite, if a concrete requirement ever justifies it
  (per YAGNI — not planned for, just not foreclosed).
- **Status:** accepted

---

## DEC-007: PostgreSQL is the single database

- **Date:** 2026-07-20
- **Context:** The tech stack listed both PostgreSQL and MongoDB without clarifying the use case for two databases in a monolith. Dual databases add operational complexity (two connection pools, two ORMs, two migration systems) with no documented benefit for an SMB e-commerce platform.
- **Chosen:** PostgreSQL only. All domain data — products, variants, attributes, inventory, carts, orders, customers, categories, collections — lives in PostgreSQL. Drizzle ORM is the standard ORM; Drizzle Kit manages migrations.
- **Rejected alternatives:** (a) MongoDB alongside PostgreSQL — rejected because no concrete requirement for a document store was identified. (b) MongoDB as the primary database — rejected because e-commerce data (orders, inventory, customers) is fundamentally relational; the attribute-based catalog requirement is better served by PostgreSQL's JSONB + relational joins than by a pure document store.
- **Implications:** Drizzle ORM becomes the single data-access abstraction. All schema work uses Drizzle Kit. No Mongoose or MongoDB drivers in the stack. The decision can be revisited if a non-relational data requirement emerges, but that would need to justify the operational cost of a second database.
- **Status:** accepted

---

## DEC-008: Next.js Route Handlers serve as the backend API

- **Date:** 2026-07-20
- **Context:** The tech stack listed both Next.js and Express.js without clarifying their respective roles. In a modular monolith with a single deployable application, maintaining two server entry points creates unnecessary operational overhead.
- **Chosen:** Next.js App Router is the single application framework. Route Handlers serve as the backend API layer. Business logic resides in modular services independent of Route Handlers; Route Handlers remain thin orchestration layers.
- **Rejected alternatives:** (a) Express.js alongside Next.js — rejected because it adds a second server to manage, deploy, and monitor with no benefit over Next.js Route Handlers for this project's scale. (b) Next.js page routes (`/api`) — rejected because App Router Route Handlers provide better type safety and colocation with the app directory structure.
- **Implications:** No Express application instance, middleware pipeline, or server entry point. Next.js middleware handles cross-cutting concerns (auth checks, rate limiting). Route Handlers call into shared service modules. If Route Handlers later become a bottleneck, extraction to a standalone Express/Fastify service is possible without rewriting business logic — but that's a Version 2 consideration.
- **Status:** accepted

---

## DEC-009: Cloudinary is the media storage provider

- **Date:** 2026-07-20
- **Context:** The architecture diagram listed "Media Storage (TBD)" but product images are a Phase A requirement. The catalog module cannot ship without a media storage decision.
- **Chosen:** Cloudinary for V1. Product images are uploaded to and served from Cloudinary. Catalog stores Cloudinary URLs/references, not image files.
- **Rejected alternatives:** (a) Local filesystem — rejected because it requires migration before deployment and doesn't support transformations. (b) S3-compatible storage — rejected because it requires more setup (bucket config, IAM, CDN) with no benefit over Cloudinary for V1's image requirements. (c) Vercel Blob — acceptable but less mature than Cloudinary's e-commerce-specific features (transformations, responsive images).
- **Implications:** No image-processing logic in the application — Cloudinary handles resizing, formats, and CDN delivery. Cloudinary's free tier (25GB storage, 25GB monthly transformations) covers V1 needs. A Cloudinary SDK wrapper belongs inside Catalog's service layer, isolated in a dedicated utility. Switching providers later means rewriting only that wrapper.
- **Status:** accepted

---

## DEC-010: Resend is the transactional email provider

- **Date:** 2026-07-20
- **Context:** The architecture diagram listed "Email Provider (TBD)" but order confirmation email is a Phase C (Core Release) requirement. The Notifications module cannot ship without a provider.
- **Chosen:** Resend for V1 transactional email. Order confirmation emails are sent via Resend's API, isolated in a dedicated service module (`emailService.ts`) inside Notifications.
- **Rejected alternatives:** (a) SendGrid — established but has a more complex setup (sender authentication, template management). (b) Amazon SES — cheapest at scale but highest setup complexity (domain verification, DKIM, sandbox limits). (c) Mailgun — comparable to Resend but with less developer-friendly SDK.
- **Implications:** A Resend API key is required in environment configuration. Resend's free tier (100 emails/day) covers V1 order confirmation volume for a small store. The `emailService.ts` module follows the same isolation pattern as `paymentService.ts` (DEC-002) — single provider, no abstraction layer. Switching providers later means rewriting `emailService.ts` only.
- **Status:** accepted

---

## DEC-011: PostgreSQL Full-Text Search for V1 product search

- **Date:** 2026-07-20
- **Context:** Product search is a Phase B requirement. The search strategy needed a decision: PostgreSQL built-in search or a dedicated search engine.
- **Chosen:** PostgreSQL Full-Text Search (`tsvector`/`tsquery`) for V1. Keyword search over product names, descriptions, and attributes uses PostgreSQL's built-in text search capabilities. Category, price, availability, and collection filtering use standard PostgreSQL queries.
- **Rejected alternatives:** (a) Elasticsearch — rejected as premature infrastructure for V1's expected catalog scale (SMB product catalogs). (b) Meilisearch — simpler than Elasticsearch but still adds an operational dependency not yet justified by a measurable bottleneck. (c) Algolia — excellent but adds a paid third-party dependency with no free tier suitable for production.
- **Implications:** Search quality is bounded by PostgreSQL's Full-Text Search capabilities — no typo-tolerance, no faceted aggregation, no relevance tuning beyond built-in ranking. These limitations are acceptable for V1's scope. A dedicated search engine (Meilisearch/Elasticsearch) is a Version 2 consideration, triggered when PostgreSQL search becomes a measurable bottleneck or search quality requirements exceed what PostgreSQL can provide.
- **Status:** accepted

---

## DEC-012: Configurable flat-rate shipping, inline in Checkout

- **Date:** 2026-07-20
- **Context:** The PRD specifies "single shipping method for V1" and checkout collects shipping addresses, but no shipping module or approach was documented. The architecture was incomplete without a decision.
- **Chosen:** V1 supports one configurable flat-rate shipping method. The logic lives inline inside Checkout — no separate Shipping module, no carrier integration.
- **Rejected alternatives:** (a) Separate Shipping module — rejected because a module with one configurable value and one purpose adds architecture overhead with no current benefit. (b) Free shipping only — too restrictive; a configurable flat rate lets each store set its own cost without development effort. (c) Carrier-calculated rates — rejected as premature; no carrier integration is a concrete requirement for V1.
- **Implications:** The shipping configuration (flat rate amount, free-shipping threshold if any) lives in application configuration, not the database. Checkout's order-creation path reads this config and applies it to the total before payment. Extracting to a Shipping module later — for multiple methods, real-time carrier rates, or zone-based pricing — means refactoring Checkout's shipping logic into its own module, not adding new infrastructure.
- **Status:** accepted

---

## DEC-013: Redis is excluded from the Core Release

- **Date:** 2026-07-20
- **Context:** Redis was listed in the tech stack without a documented use case. Caching, rate limiting, and sessions were listed as potential uses but none were justified by a current requirement or a measurable bottleneck.
- **Chosen:** Redis is intentionally excluded from the Core Release (Phases A–D). No architecture depends on Redis. After the Core Release is complete, Redis will be introduced as an engineering enhancement for product/category caching, rate limiting, session storage (if justified), and future background jobs. Each Redis addition must be justified by a measured bottleneck at that time.
- **Rejected alternatives:** (a) Including Redis in Core Release with speculative uses (caching everything, session store) — rejected per YAGNI; adding an operational dependency without a concrete, measured bottleneck is premature optimization.
- **Implications:** No Redis connection, no cache invalidation logic, no background job infrastructure in V1. Rate limiting uses in-memory or simple database-backed approaches. Session/token data stays in the database. This keeps deployment simple (PostgreSQL only + external services) and avoids operational complexity until a measurable need exists.
- **Status:** accepted
