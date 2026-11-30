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
- **Context:** The tech stack listed both PostgreSQL and MongoDB without
  clarifying the use case for two databases in a monolith. Dual databases
  add operational complexity (two connection pools, two ORMs, two migration
  systems) with no documented benefit for an SMB e-commerce platform.
- **Chosen:** PostgreSQL only. All domain data — products, variants,
  attributes, inventory, carts, orders, customers, categories, collections
  — lives in PostgreSQL. Drizzle ORM is the standard ORM; Drizzle Kit
  manages migrations.
- **Rejected alternatives:** (a) MongoDB alongside PostgreSQL — rejected
  because no concrete requirement for a document store was identified.
  (b) MongoDB as the primary database — rejected because e-commerce data
  (orders, inventory, customers) is fundamentally relational; the
  attribute-based catalog requirement is better served by PostgreSQL's
  JSONB + relational joins than by a pure document store.
- **Implications:** Drizzle ORM becomes the single data-access abstraction.
  All schema work uses Drizzle Kit. No Mongoose or MongoDB drivers in the
  stack. The decision can be revisited if a non-relational data requirement
  emerges, but that would need to justify the operational cost of a second
  database.
- **Status:** accepted
- **Addendum (2026-11-11):** DEC-040 defers the `collections` table out of Core V1, and DEC-044 formally introduces it as part of Enhancement Backlog Step 2A. The original inclusion of `collections` in the V1 scope here is superseded.

---

## DEC-008: Next.js Route Handlers serve as the backend API

- **Date:** 2026-07-20
- **Context:** The tech stack listed both Next.js and Express.js without
  clarifying their respective roles. In a modular monolith with a single
  deployable application, maintaining two server entry points creates
  unnecessary operational overhead.
- **Chosen:** Next.js App Router is the single application framework.
  Route Handlers serve as the backend API layer. Business logic resides in
  modular services independent of Route Handlers; Route Handlers remain
  thin orchestration layers.
- **Rejected alternatives:** (a) Express.js alongside Next.js — rejected
  because it adds a second server to manage, deploy, and monitor with no
  benefit over Next.js Route Handlers for this project's scale. (b) Next.js
  page routes (`/api`) — rejected because App Router Route Handlers provide
  better type safety and colocation with the app directory structure.
- **Implications:** No Express application instance, middleware pipeline,
  or server entry point. Next.js middleware handles cross-cutting concerns
  (auth checks, rate limiting). Route Handlers call into shared service
  modules. If Route Handlers later become a bottleneck, extraction to a
  standalone Express/Fastify service is possible without rewriting business
  logic — but that's a Version 2 consideration.
- **Status:** accepted

---

## DEC-009: Cloudinary is the media storage provider

- **Date:** 2026-07-20
- **Context:** The architecture diagram listed "Media Storage (TBD)" but
  product images are a Phase A requirement. The catalog module cannot ship
  without a media storage decision.
- **Chosen:** Cloudinary for V1. Product images are uploaded to and served
  from Cloudinary. Catalog stores Cloudinary URLs/references, not image
  files.
- **Rejected alternatives:** (a) Local filesystem — rejected because it
  requires migration before deployment and doesn't support transformations.
  (b) S3-compatible storage — rejected because it requires more setup
  (bucket config, IAM, CDN) with no benefit over Cloudinary for V1's image
  requirements. (c) Vercel Blob — acceptable but less mature than
  Cloudinary's e-commerce-specific features (transformations, responsive
  images).
- **Implications:** No image-processing logic in the application —
  Cloudinary handles resizing, formats, and CDN delivery. Cloudinary's free
  tier (25GB storage, 25GB monthly transformations) covers V1 needs. A
  Cloudinary SDK wrapper belongs inside Catalog's service layer, isolated
  in a dedicated utility. Switching providers later means rewriting only
  that wrapper.
- **Status:** accepted

---

## DEC-010: Resend is the transactional email provider

- **Date:** 2026-07-20
- **Context:** The architecture diagram listed "Email Provider (TBD)" but
  order confirmation email is a Phase C (Core Release) requirement. The
  Notifications module cannot ship without a provider.
- **Chosen:** Resend for V1 transactional email. Order confirmation emails
  are sent via Resend's API, isolated in a dedicated service module
  (`emailService.ts`) inside Notifications.
- **Rejected alternatives:** (a) SendGrid — established but has a more
  complex setup (sender authentication, template management). (b) Amazon
  SES — cheapest at scale but highest setup complexity (domain
  verification, DKIM, sandbox limits). (c) Mailgun — comparable to Resend
  but with less developer-friendly SDK.
- **Implications:** A Resend API key is required in environment
  configuration. Resend's free tier (100 emails/day) covers V1 order
  confirmation volume for a small store. The `emailService.ts` module
  follows the same isolation pattern as `paymentService.ts` (DEC-002) —
  single provider, no abstraction layer. Switching providers later means
  rewriting `emailService.ts` only.
- **Status:** accepted

---

## DEC-011: PostgreSQL Full-Text Search for V1 product search

- **Date:** 2026-07-20
- **Context:** Product search is a Phase B requirement. The search strategy
  needed a decision: PostgreSQL built-in search or a dedicated search
  engine.
- **Chosen:** PostgreSQL Full-Text Search (`tsvector`/`tsquery`) for V1.
  Keyword search over product names, descriptions, and attributes uses
  PostgreSQL's built-in text search capabilities. Category, price,
  availability, and collection filtering use standard PostgreSQL queries.
- **Rejected alternatives:** (a) Elasticsearch — rejected as premature
  infrastructure for V1's expected catalog scale (SMB product catalogs).
  (b) Meilisearch — simpler than Elasticsearch but still adds an
  operational dependency not yet justified by a measurable bottleneck.
  (c) Algolia — excellent but adds a paid third-party dependency with no
  free tier suitable for production.
- **Implications:** Search quality is bounded by PostgreSQL's Full-Text
  Search capabilities — no typo-tolerance, no faceted aggregation, no
  relevance tuning beyond built-in ranking. These limitations are
  acceptable for V1's scope. A dedicated search engine
  (Meilisearch/Elasticsearch) is a Version 2 consideration, triggered when
  PostgreSQL search becomes a measurable bottleneck or search quality
  requirements exceed what PostgreSQL can provide.
- **Status:** accepted
- **Addendum (2026-10-20):** The V1 search scope is **product name +
  description only**; the "and attributes" wording above is not implemented
  and should not be read as a requirement. Option values live in join tables
  that a single indexed column cannot cover without trigger-maintained
  aggregates, and the accepted trade-off is that option-value matching is
  out of scope. Implementation: a PostgreSQL **generated** `products.
  search_vector` tsvector column (`english` config, `name` + `description`)
  with a GIN index — maintained by the database on every write path
  (services, seeds, imports, raw inserts) and backfilled when the migration
  adds it — queried with `websearch_to_tsquery('english', …)` and ordered by
  `ts_rank` with deterministic `created_at`/`id` tiebreaks. See
  `docs/architecture/erd.md` and
  `src/modules/catalog/services/storefront-service.ts`.

---

## DEC-012: Configurable flat-rate shipping, inline in Checkout

- **Date:** 2026-07-20
- **Context:** The PRD specifies "single shipping method for V1" and
  checkout collects shipping addresses, but no shipping module or approach
  was documented. The architecture was incomplete without a decision.
- **Chosen:** V1 supports one configurable flat-rate shipping method. The
  logic lives inline inside Checkout — no separate Shipping module, no
  carrier integration.
- **Rejected alternatives:** (a) Separate Shipping module — rejected
  because a module with one configurable value and one purpose adds
  architecture overhead with no current benefit. (b) Free shipping only —
  too restrictive; a configurable flat rate lets each store set its own
  cost without development effort. (c) Carrier-calculated rates — rejected
  as premature; no carrier integration is a concrete requirement for V1.
- **Implications:** The shipping configuration (flat rate amount,
  free-shipping threshold if any) lives in application configuration, not
  the database. Checkout's order-creation path reads this config and
  applies it to the total before payment. Extracting to a Shipping module
  later — for multiple methods, real-time carrier rates, or zone-based
  pricing — means refactoring Checkout's shipping logic into its own
  module, not adding new infrastructure.
- **Status:** accepted
- **Addendum (2026-11-11):** DEC-031 clarifies and supersedes the "free-shipping threshold if any" clause. V1 checkout applies a strict flat rate with no free-shipping threshold.

---

## DEC-013: Redis is excluded from the Core Release

- **Date:** 2026-07-20
- **Context:** Redis was listed in the tech stack without a documented use
  case. Caching, rate limiting, and sessions were listed as potential uses
  but none were justified by a current requirement or a measurable
  bottleneck.
- **Chosen:** Redis is intentionally excluded from the Core Release
  (Phases A–D). No architecture depends on Redis. After the Core Release
  is complete, Redis will be introduced as an engineering enhancement for
  product/category caching, rate limiting, session storage (if justified),
  and future background jobs. Each Redis addition must be justified by a
  measured bottleneck at that time.
- **Rejected alternatives:** (a) Including Redis in Core Release with
  speculative uses (caching everything, session store) — rejected per
  YAGNI; adding an operational dependency without a concrete, measured
  bottleneck is premature optimization.
- **Implications:** No Redis connection, no cache invalidation logic, no
  background job infrastructure in V1. Rate limiting uses in-memory or
  simple database-backed approaches. Session/token data stays in the
  database. This keeps deployment simple (PostgreSQL only + external
  services) and avoids operational complexity until a measurable need
  exists.
- **Superseded in part:** DEC-056 introduces Upstash Redis for rate limiting
  only. Redis caching, session storage, and background jobs remain excluded
  from V1.
- **Status:** accepted; partially superseded by DEC-056 (rate limiting only)

---

## DEC-014: Inventory is a separate table, not a column on variants

- **Date:** 2026-07-21
- **Context:** `modules.md` defines Inventory as its own module, distinct
  from Catalog, but a naive schema would put stock quantity directly on
  `variants` — Catalog's table — which quietly erases that boundary at the
  data layer (the exact risk DEC-006 names as the cost of a monolith
  without enforced boundaries).
- **Chosen:** `inventory` as its own table, one-to-one with `variants` via
  a unique FK, holding `quantity` and `low_stock_threshold`.
- **Rejected alternatives:** `quantity` as a column on `variants` —
  rejected because it makes the module boundary aspirational rather than
  real; whoever needs stock data would naturally reach into Catalog's
  table since that's where the column lives.
- **Implications:** Every variant fetch that needs stock requires a join
  instead of a plain select — a small, worthwhile cost. Whoever writes
  stock-adjustment or low-stock-alert logic touches `inventory`, never
  `variants`, which is what makes DEC-006's boundary enforceable rather
  than just documented.
- **Status:** accepted

---

## DEC-015: Product status as three orthogonal fields, not one enum

- **Date:** 2026-07-21
- **Context:** Draft/published/disabled/archived had accumulated across
  earlier documents with no stated relationship between them — a genuine
  ambiguity flagged before `erd.md` was written.
- **Chosen:** Three independent fields on `products`: `status`
  (draft/published), `is_disabled` (boolean), `deleted_at` (nullable
  timestamp, doubles as the soft-delete/archive mechanism). "Purchasable"
  is always `status = 'published' AND is_disabled = false AND deleted_at
  IS NULL` — one readable check, used everywhere (storefront, admin,
  sitemap).
- **Rejected alternatives:** A single flat enum covering every combination
  — rejected because it eventually needs states like
  `published_but_disabled`, and that combinatorial growth is exactly what
  a hard-to-reverse schema mistake looks like months in.
- **Implications:** Any code checking purchasability must use the full
  three-way check, not just `status` — a discipline that needs to be
  documented somewhere devs will actually see it (e.g. a shared query
  helper), or it'll get partially reimplemented incorrectly.
- **Status:** accepted

---

## DEC-016: Every product has at least one variant, always

- **Date:** 2026-07-21
- **Context:** Price, SKU, and stock live only on `variants` (never on
  `products`), which means a "simple" product with no real options still
  needs a variant to hold its price and SKU.
- **Chosen:** Every product gets ≥1 variant. If an admin defines no
  options, the product-creation flow silently auto-creates one default
  variant using the submitted price/SKU.
- **Rejected alternatives:** Letting simple products skip variants
  entirely (price/SKU on the product) — rejected because it means every
  downstream consumer (cart, checkout, inventory decrement) needs an
  if/else for "does this product use variants," permanently. Retrofitting
  this after that branching exists elsewhere is a rewrite, not a tweak.
- **Implications:** The real cost of this decision lives entirely in one
  place: Catalog's product-creation logic must auto-create the default
  variant. Every other module — cart, checkout, inventory — only ever
  handles variants, never products directly, and needs no special-casing.
  This is the one place the simplification has an implementation cost, so
  it's called out explicitly rather than left implicit in the schema.
- **Status:** accepted
- **Addendum (2026-11-11):** DEC-019 explicitly supersedes the rule that a product must *always* have a variant upon creation. Draft products may legitimately exist with zero variants; the "≥1 variant" requirement is instead enforced exclusively during the draft-to-published transition.

---

## DEC-017: Images belong to products; variants reference one representative image

- **Date:** 2026-07-21
- **Context:** Needed to decide whether product images are owned by the
  product or scoped per-variant (e.g. a different photo set per color).
- **Chosen:** `product_images` belongs to `products` (stored via
  Cloudinary — DEC-009). `variants.image_id` is a nullable FK pointing to
  one representative image from that set.
- **Rejected alternatives:** Images scoped directly to variants —
  rejected under YAGNI; no concrete vertical currently needs per-variant
  photo sets, and this would duplicate image rows across variants that
  share a photo (e.g. Blue/S and Blue/M).
- **Implications:** No duplication, and swapping the gallery when a
  customer picks a color is a single FK lookup. Explicitly accepted
  limitation: can't yet show multiple angles that vary by option value
  (e.g. different angles per color, same angles across all sizes) — if
  that's ever needed, it's an additive schema change (tagging images by
  option value), not a breaking one. `variants.image_id`, if set, is not
  currently constrained to belong to the same `product_id` — a known gap,
  not enforced by a plain FK; left to application-level validation rather
  than a composite FK, to keep the schema simple until this bites in
  practice.
- **Status:** accepted

---

## DEC-018: Deletion policy across the catalog schema

- **Date:** 2026-07-21
- **Context:** The original ERD plan called for explicit deletion rules,
  but the first full schema draft specified none — meaning actual
  behavior would default to whatever Drizzle/Postgres does silently
  (`NO ACTION`), rather than a decision anyone made.
- **Chosen:** `RESTRICT` by default anywhere a cascade could silently
  violate a business invariant or destroy history; `CASCADE` only for rows
  that are genuinely meaningless without their parent.
  - `CASCADE`: `product_images.product_id`, `product_options.product_id`,
    `product_option_values.option_id`, `variant_option_values.variant_id`,
    `inventory.variant_id`, `product_categories.product_id`
  - `RESTRICT`: `variants.product_id` (protects future Orders' historical
    references to `variant_id` — see Implications), `product_categories.
    category_id` (protects the "≥1 category" business rule from being
    silently violated by a category delete), `variant_option_values.
    option_value_id` (prevents deleting a value still in use by a
    variant's combination)
  - `SET NULL`: `categories.parent_id` (deleting a parent promotes
    children to top-level rather than deleting or blocking), `variants.
    image_id` (deleting an image just clears the variant's representative
    image)
- **Rejected alternatives:** Leaving deletion behavior unspecified and
  accepting Postgres/Drizzle defaults — rejected because that means the
  actual behavior was never actually decided, just defaulted into,
  directly contradicting this project's own decision-logging discipline.
- **Implications:** `products → variants` uses `RESTRICT` specifically
  because Phase C will add Orders referencing `variant_id` — a `CASCADE`
  here would let a hard product delete silently orphan historical order
  line items. Products already soft-delete via `deleted_at` in normal
  operation; a hard delete of a product with order history should be a
  blocked, deliberate action, not a silent cascade. `product_categories.
  category_id` using `RESTRICT` means Catalog must explicitly reassign or
  block category deletion rather than letting a product silently drop
  below the required minimum of one category — the app-level "≥1
  category" rule and the schema's deletion policy have to agree with each
  other, or this invariant breaks quietly.
- **Status:** accepted

---

## DEC-019: Catalog completeness invariants enforced at publish time, not creation time

- **Date:** 2026-07-22
- **Context:** Two invariants — "every product has ≥1 category" and
  "every product has ≥1 variant" — can't be expressed by the schema alone
  (a join table and a FK can't enforce a minimum). Left unaddressed, this
  implicitly requires product creation to be one atomic multi-table
  transaction (product + variant + category link, all-or-nothing) or risk
  orphan products from a failed partial write.
- **Chosen:** Both invariants are validated as a precondition for the
  `draft → published` status transition, not at product creation. A draft
  product may legitimately exist with zero categories or zero variants
  while an admin is mid-edit.
- **Rejected alternatives:** Enforcing both invariants atomically at
  creation (single wrapping transaction across products, variants, and
  product_categories) — rejected because it fights a realistic multi-step
  admin creation flow (shell → add variants → assign categories → publish)
  and forces a UX constraint that doesn't need to exist, given `status`
  already distinguishes purchasable from not-yet-purchasable.
- **Implications:** Catalog's "publish" operation must explicitly validate
  both invariants before flipping `status` to `published`, and return a
  clear, specific error if either is unmet — this validation logic is now
  load-bearing and needs test coverage, not just the happy path. Product
  creation itself no longer needs to be transactional across all three
  tables, simplifying the admin creation flow. The purchasable check
  (DEC-015) already excludes drafts regardless of category/variant count,
  so an incomplete draft is never customer-visible in the meantime.
- **Status:** accepted

---

## DEC-019a: Post-publish invariants enforced in the service layer

- **Date:** 2026-07-22
- **Context:** DEC-019 moved the "≥1 variant" and "≥1 category" invariant
  checks to the draft→published transition. That covers creation-time
  completeness, but a published product can still lose its last variant or
  category later via delete/unlink operations — and any product still
  purchasable must never be left violating either invariant.
- **Chosen:** Post-publish invariant maintenance is enforced in the service
  layer at delete/unlink time — e.g. `deleteVariant()` and
  `unlinkCategory()` must reject the operation if it would leave a
  published product with zero of either. Not enforced by the schema.
- **Rejected alternatives:** Schema-level enforcement — rejected because a
  join table and a unique FK can't express a minimum-count rule, the same
  reason DEC-019 gave at creation time.
- **Implications:** Catalog's variant-delete and category-unlink paths need
  a guard that checks the product's `status` and remaining counts before
  the delete, returning a clear error when the operation would violate an
  invariant. This is implementation work deferred to when those delete
  endpoints are actually built — no stubs now — but the contract is logged
  here so it isn't forgotten.
- **Status:** accepted

---

## DEC-020: Single currency, integer minor units, currency at application config level

- **Date:** 2026-07-22
- **Context:** `variants.price` is stored as an integer with no currency
  column. This was an implicit assumption carried from earlier scope
  discussions (multi-currency is Version 2 per `scope.md`) but never
  formally logged — worth making explicit given how much rigor the schema
  already applies to money handling elsewhere.
- **Chosen:** V1 is single-currency. `price` is an integer in minor units
  with no currency column; the store's currency is configured at the
  application level (config, not database), applied uniformly to every
  price in the system.
- **Rejected alternatives:** A `currency` column on `variants` (or a
  currency table) — rejected under YAGNI; no concrete multi-currency
  requirement exists yet, and `scope.md` already places multi-currency in
  Version 2.
- **Implications:** Adding multi-currency later is a real schema
  migration, not a config change — a `currency` column would need to be
  added and backfilled, and every price-comparison/display code path
  audited for a currency assumption it didn't know it was making. That
  cost is accepted now, consistent with DEC-002 and DEC-006's general
  pattern of paying a refactor cost later rather than an abstraction cost
  now, for a requirement that isn't concrete yet.
- **Status:** accepted

---

## DEC-021: `better-auth` for authentication

- **Date:** 2026-08-03
- **Context:** Issue #3 requires implementing authentication (Google OAuth, email/password) and RBAC. The project's `CLAUDE.md` designates auth library selection as an architectural gate.
- **Chosen:** `better-auth`. It supports the required providers (Google, email/password), has a Drizzle adapter for the existing PostgreSQL database, and integrates with the Next.js App Router. Its less opinionated design aligns with the project's YAGNI and "simplicity first" principles, offering control without the high level of abstraction of alternatives.
- **Rejected alternatives:**
  - **`next-auth`**: A very popular and robust choice, but it is more opinionated and brings a larger abstraction layer. `better-auth` provides the necessary features with a simpler API surface for this project's needs.
  - **Custom solution**: Building a solution from scratch using libraries like `bcrypt` and manual session management was considered. While offering maximum control, it was rejected due to the increased security risk and implementation complexity, especially with OAuth integration. `better-auth` provides a secure, battle-tested foundation.
- **Implications:**
  - The project will take a dependency on `better-auth` and its Drizzle adapter.
  - The database schema will be extended to include tables required by `better-auth` (for sessions, accounts, etc.), which can be mapped to the existing `users` table.
  - Authentication logic will be centralized around `better-auth`'s configuration and API, following its patterns for route handlers, server/client usage, and middleware/proxy.
  - Password reset emails will be handled by integrating Resend (DEC-010) with `better-auth`'s `sendResetPassword` hook.
- **Status:** accepted

---

## DEC-022: `better-auth` tables exempt from UUID-PK convention

- **Date:** 2026-08-04
- **Context:** The project convention is to use UUIDs for all primary keys. However, `better-auth` generates its own `text`-based IDs for its tables (`session`, `account`, `verification`).
- **Chosen:** Accept the `text` primary keys for `better-auth` managed tables as a documented exception to the UUID-everywhere rule.
- **Rejected alternatives:** Configuring `better-auth`'s `advanced.database.generateId` to produce UUIDs. While possible, this would add complexity and fight the library's defaults for the sake of internal consistency, increasing the risk of subtle bugs in the authentication layer. Logging the exception is simpler and safer.
- **Implications:** The three `better-auth` tables will use `text` primary keys. This is a known, accepted inconsistency. Developers should not "fix" these tables to use UUIDs, as it would break the `better-auth` adapter.
- **Status:** accepted
- **Addendum (2026-08-05):** DEC-025 later configures `generateId` (a
  per-model callback, not a global setting) such that `session`/`account`/
  `verification` receive UUID-formatted ID strings instead of
  `better-auth`'s default format — the value-format outcome the alternative
  rejected above would have produced, even though the mechanism differs.
  That change was forced by an unrelated problem (`users.id`, not covered
  by this decision, needed valid UUID strings or signup fails outright),
  not by revisiting the reasoning here. This decision's actual subject —
  `session`/`account`/`verification` keep `text`-typed primary keys — is
  unchanged. See DEC-025 for the full reasoning.

## DEC-023: Authentication behavior — verification, linking, reset, sessions

- Date: 2026-08-05
- Context: DEC-021 chose `better-auth`; four behavioral decisions were left
  open (email verification timing, OAuth/credential account linking,
  password reset delivery, session mechanism).
- Chosen:
  - Email verification: `requireEmailVerification: true`. User row is
    created at signup regardless; login is blocked until the link is
    clicked. `sendOnSignUp: true`, `autoSignInAfterVerification: true`.
  - Account linking: default (implicit) linking. A Google login matching an
    existing credential-account email auto-links to that user, since Google
    provider-verifies the email. `accountLinking.trustedProviders: ["google"]`
    set explicitly rather than relying on unstated default behavior.
  - Password reset: link-based (`sendResetPassword`), not OTP. No
    `emailOTP` plugin. `revokeSessionsOnPasswordReset: true` — a
    successful reset kills all other active sessions for that user.
  - Sessions: `better-auth` default DB-backed session (opaque token,
    httpOnly cookie, session row in `session` table). No JWT
    access/refresh pair — unnecessary for a modular monolith (DEC-006)
    with no external services needing stateless verification.
- Rejected alternatives:
  - Custom pending-signup state (no user row until verified) — real extra
    complexity for no concrete benefit; an unverified, can't-log-in row is
    harmless.
  - `disableImplicitLinking: true` — more secure against cross-provider
    confusion but adds support burden for a storefront where frictionless
    checkout matters more; Google's own email verification makes implicit
    linking safe here.
  - OTP-based reset (`emailOTP` plugin) — better on mobile, but a second
    plugin, more client code, and (for a proper 3-step flow) an extra
    `checkVerificationOtp()` call to implement. Not worth it for V1.
  - JWT/stateless sessions — loses instant revocation and immediate
    role-change propagation for no benefit in a monolith.
- Status: accepted

## DEC-024: `users` table extended with `better-auth` core fields

- **Date:** 2026-08-05
- **Context:** `better-auth`'s core `user` model requires `name`,
  `emailVerified`, and `image`. The original `users` table (id, email,
  role, timestamps) didn't have them — signup and email verification would
  fail at the database layer on first use.
- **Chosen:**
  - Added `name` (text, not null), `emailVerified` (boolean, default false,
    not null), `image` (text, nullable) to `users`.
  - `users` uses camelCase JS keys for these fields (`emailVerified`,
    `createdAt`, `updatedAt`) rather than snake_case, since `better-auth`'s
    Drizzle adapter matches fields by JS property key, not SQL column name.
    Matches the pattern already used in `session`/`account`. Column names
    stay snake_case; every other table keeps snake_case JS keys too.
- **Rejected alternatives:**
  - Configuring `user.fields` mappings in the `better-auth` config instead
    of renaming the JS keys — more config surface for no benefit, and
    inconsistent with how `session`/`account` already handle this.
- **Implications:** `users` is now a second documented exception (after
  DEC-022) to the project's snake_case JS-key convention — required
  wherever `better-auth` reads/writes a field directly. Don't "fix"
  `emailVerified`/`createdAt`/`updatedAt` back to snake_case; it would
  silently break `better-auth`'s field lookup.
- **Status:** accepted

## DEC-025: Per-model `generateId` callback — `users` deferred to Postgres, `better-auth` tables get UUID-formatted strings

- **Date:** 2026-08-05
- **Context:** `users.id` is a native `uuid` column, but `better-auth` by
  default generates and inserts its own non-UUID-formatted ID string at the
  application level, ignoring the column's `defaultRandom()`. This is
  reasoned from a confirmed, widely-reported failure for this exact shape
  (Drizzle + Postgres + uuid column + no `generateId` override) — **not yet
  run against this project's own database.** Needs an actual signup test
  before this is truly "accepted." `better-auth` supports a documented,
  first-class pattern for exactly this — mixed ID types across models via a
  `generateId` callback function, branching on `options.model`.
- **Chosen:** A callback that returns `false` for the `user` model (defers
  to Postgres's `defaultRandom()` — the same mechanism every other UUID PK
  in this schema already uses) and `crypto.randomUUID()` for every other
  model. Preferred over a global `generateId: "uuid"` setting because that
  would make `better-auth` always generate `users.id` in JS and override
  the column's own default — dead code, and the only UUID PK in the schema
  not actually using `defaultRandom()`. The callback avoids that
  inconsistency for `users` specifically.
- **Rejected alternatives:**
  - `advanced.database.generateId: false` (defer entirely to the database,
    globally) — `session`, `account`, `verification` all have
    `id: text("id").primaryKey()` with **no DB-level default at all** (only
    `users.id` has `.defaultRandom()`). Global `false` would leave those
    three tables with no ID generation mechanism and break every insert.
  - `advanced.database.generateId: "uuid"` (global) — works, but makes
    `users.id`'s `defaultRandom()` dead code (see Chosen).
- **Implications:** This does **not** fully avoid DEC-022's territory —
  `session`/`account`/`verification` still get their ID *value format*
  changed from `better-auth`'s default string to a UUID-formatted string,
  same as the global setting would have done. DEC-022's actual decision —
  `text`-typed primary keys for those three tables — is unchanged. A
  variant that preserves their exact original ID format (by calling
  `better-auth`'s internal default generator directly instead of
  `crypto.randomUUID()`) was considered but not adopted — it depends on an
  internal utility path that hasn't been confirmed as stable public API,
  which is a worse risk than a cosmetic string-format change on `text`
  columns.
<!-- - **Status:** proposed — needs an actual signup test against the real
  database before flipping to accepted. -->
- **Status:** Accepted — the signup test was run successfully against the real database, confirming that `users.id` is generated by Postgres and the other three tables get UUID-formatted strings.

## DEC-026: Transaction-capable Neon driver (`neon-serverless` Pool) replaces `neon-http`

- **Date:** 2026-10-09
- **Context:** Issue #7's catalog writes span several tables — creating a
  product can write `products`, `variants` (default variant, DEC-016), and
  `product_categories`/`variant_option_values` together. The existing
  `drizzle-orm/neon-http` client throws `"No transactions support in
  neon-http driver"` (`node_modules/drizzle-orm/neon-http/session.js`), so an
  atomic multi-table write was impossible and integration tests had no clean
  rollback/isolation mechanism.
- **Chosen:** `src/lib/db/client.ts` and `test-client.ts` use
  `@neondatabase/serverless`'s `Pool` with `drizzle-orm/neon-serverless`,
  enabling `db.transaction()`. Verified the dev URL connects over both HTTP and
  Pool so the change is transport-only, not a connection-string change.
- **Rejected alternatives:** (a) Keeping `neon-http` and writing sequential
  non-transactional steps — rejected because a mid-operation failure leaves
  partial variant/option/inventory rows. (b) A hybrid with HTTP for reads and a
  second Pool client for writes — rejected as two clients to maintain for no
  benefit.
- **Implications:** Write paths can now be atomic. The Pool driver needs a
  WebSocket implementation; Node 22+ provides a global `WebSocket`, and the
  driver falls back if not present. Pool connections are reused rather than
  per-query HTTP, which changes (and should improve) connection behaviour under
  serverless load. All existing reads are unaffected; better-auth's Drizzle
  adapter accepts the new instance unchanged.
- **Status:** accepted

## DEC-027: Backend layering — thin Route Handlers over module services

- **Date:** 2026-10-09
- **Context:** `modules.md` deliberately deferred code organization ("how it's
  physically organized in code is a later decision"). Issue #7 needed that
  decision before any catalog endpoint was written, or each endpoint would
  invent its own shape.
- **Chosen:** Route Handlers are thin adapters (auth guard → zod validation →
  service call → JSON); business logic lives in `src/modules/<module>/services`;
  typed domain errors (`src/lib/api/errors.ts`) are mapped to HTTP in exactly
  one place (`handle()` in `src/lib/api/handler.ts`); one error envelope
  (`{ error: { code, message, details } }`); validation is per-module, not
  centralized. Documented in `docs/architecture/backend.md`.
- **Rejected alternatives:** (a) Fat Route Handlers with inline queries —
  rejected because module boundaries would exist in name only. (b) A generic
  repository/crud abstraction — rejected under YAGNI; no current need for one
  shape across resources that differ enough to make it a leaky abstraction.
- **Implications:** New endpoints follow one recognizable shape. Adding a
  resource means adding a service + a thin route, not new plumbing. The cost is
  a little ceremony per endpoint (five files' worth of conventions), which is
  worth it the moment a second endpoint needs the same error semantics.
- **Status:** accepted
- **Addendum (2026-11-11):** DEC-054 introduces a deliberate security exception to the standard error envelope. To prevent enumeration, `POST /api/orders/resend-link` returns a generic `200 OK` message for malformed or invalid inputs rather than the standard `400` error envelope.

## DEC-028: Admin provisioning via idempotent seed; RBAC guard helpers

- **Date:** 2026-10-09
- **Context:** Issue #3 requires a customer/admin split and route protection,
  but with no admin UI until Phase D there is no in-app way to create the first
  administrator, and no defined way for handlers to enforce roles.
- **Chosen:** `scripts/seed.ts` idempotently creates (or promotes) an admin
  from `ADMIN_EMAIL`/`ADMIN_PASSWORD`, hashing with better-auth's own
  `hashPassword` and inserting a `credential` account directly (avoids needing
  the Next request context the `nextCookies` plugin requires), forcing
  `emailVerified` so the seed admin can sign in immediately. RBAC enforcement
  lives in `src/lib/auth/server.ts` (`requireSession`/`requireRole`/
  `requireAdmin`); all `/api/admin/*` routes call it.
- **Rejected alternatives:** (a) Manual DB edits to promote an admin — error
  prone and undocumented. (b) Building admin screens now — contradicts the
  Phase D boundary in `scope.md`. (c) Creating the admin through
  `auth.api.signUpEmail` in the seed — ties a CLI script to the Next runtime
  via the `nextCookies` plugin.
- **Implications:** `ADMIN_EMAIL`/`ADMIN_PASSWORD` are documented in
  `.env.example`; running `pnpm db:seed` is the supported way to get an admin.
  The RBAC helpers are the single enforcement point — handlers must not roll
  their own role checks. Middleware stays an optimistic cookie check only; the
  authoritative check is always in the handler.
- **Status:** accepted

## DEC-029: Storefront URL structure

- **Date:** 2026-10-20
- **Context:** DEC-004 requires the product/category URL structure to be
  settled early, before content structure makes retrofitting canonicals
  disruptive. Phase B needed concrete routes for listing, detail, category
  browsing, search, and filtering.
- **Chosen:** `/products` (listing + filters), `/products/[slug]` (product
  detail), `/categories` (hierarchy index), `/categories/[slug]` (category
  listing + filters), `/search?q=…`. Page 1 is the clean path (no `?page`
  parameter); deeper pages carry `?page=N`. Search and filtered URLs are
  `noindex` and canonicalize to their clean base page, except that a
  category-only filter on `/products` canonicalizes to the equivalent
  `/categories/[slug]` page.
- **Rejected alternatives:** Nested catch-all category paths — rejected as
  unnecessary for V1's shallow trees and harder to canonicalize; a `/catalog`
  prefix — rejected as extra indirection with no current benefit.
- **Implications:** The URL structure is now stable for sitemap, robots,
  metadata, and canonical generation; changing it later requires redirects.
  `/products?categorySlug=…` and `/categories/[slug]` render the same listing
  (same service filter, ordering, pagination), so only the category URL is
  indexable.
- **Status:** accepted

## DEC-030: Storefront reads via Server Components calling catalog services

- **Date:** 2026-10-20
- **Context:** Storefront pages are server-rendered and SEO-critical. DEC-008
  names Route Handlers as the backend API layer, but Phase B had no
  client-side consumer that needed a public read API.
- **Chosen:** Storefront Server Components call the catalog module services
  directly (`listStorefrontProducts`, `getStorefrontProduct`,
  `categoryService.listCategories`). No public read Route Handlers exist for
  SSR.
- **Rejected alternatives:** Adding public read APIs now and consuming them
  from Server Components — rejected under YAGNI: an extra HTTP hop and a
  second contract to maintain with no current client consumer.
- **Implications:** All storefront surfaces share B1's read contract and its
  visibility, pricing, availability, search, and category-descendant
  semantics; none of those rules are reimplemented in pages. When a real
  client-side consumer appears (e.g. Phase C cart interactions), Route
  Handlers can be added then, delegating to the same services — this decision
  does not foreclose that.
- **Status:** accepted

## DEC-031: Stripe-hosted Checkout Session, created after the pending order

- **Date:** 2026-10-27
- **Context:** Phase C must collect payment for a cart. DEC-002 fixes Stripe
  and requires every SDK call inside one Payments module. The project also
  requires guest checkout and a shipping address in its own form, and
  decision 2 requires stock to be reserved before the session exists.
- **Chosen:** Stripe-hosted Checkout Session (redirect). Checkout collects
  email and the shipping address in our form; Stripe collects card and
  billing. The server creates the `pending` order (`orders` + `order_items` +
  stock reservation + a `pending` `payments` row) in one transaction, then
  creates the Stripe session with `customer_email` and
  `client_reference_id`, `{ orderId, orderNumber }` metadata, a single line
  item whose amount is the order total, a short `expires_at`, and
  success/cancel URLs on our domain. Shipping is a flat rate from
  `siteConfig.shipping.flatRateMinorUnits` with no free-shipping threshold in
  V1 (this clarifies the "if any" wording in DEC-012). V1 restricts the
  session to the card payment method. ASSUMPTION: card-only, so asynchronous
  payment states do not arise. UNCERTAIN: verify in Stripe docs the
  `expires_at` minimum (believed 30 minutes), metadata limits, and the exact
  `payment_status` value. Card-only is expressed with the SDK's
  `allowed_payment_method_types: ["card"]` (the installed stripe SDK, v23, no
  longer types `payment_method_types` on session creation).
- **Rejected alternatives:**
  - Payment Element / Payment Intents with a custom card form — more client
    code, more of the payment UI and SCA handling on us, and no hosted
    address collection. It buys control V1 does not need.
  - Creating the Stripe session before the order — then a successful payment
    could exist for an order whose stock reservation failed, forcing a refund
    path. Directly contradicts decision 2.
  - Itemized Stripe line items (products + shipping) — Stripe would recompute
    a total that must match our snapshot exactly; our order snapshot is the
    contract. The Stripe page shows the final total, and the confirmation
    email carries the item detail.
  - Enabling every Stripe payment method — introduces
    `async_payment_succeeded` / `async_payment_failed` windows and a longer
    state machine for no V1 requirement.
- **Implications:** The checkout UX leaves the site and returns via
  redirects; redirects are never trusted as payment proof, only webhooks
  are. No billing address is stored anywhere. Stripe ids live only in
  `payments`. A second provider would still mean rewriting
  `payment-service.ts` (DEC-002), not adding an adapter. Enabling async
  payment methods later requires adding the async state transitions and
  their events.
- **Status:** accepted

## DEC-032: Stock reserved by decrementing `inventory` in the order transaction

- **Date:** 2026-10-27
- **Context:** Two customers can check out the last unit concurrently, and
  the system must never oversell. The PRD validates stock at checkout, not at
  add-to-cart. Decision 2 requires reservation in the same transaction as the
  pending order, before Stripe, with release on expiry/failure and **no cron,
  queue, or Redis**.
- **Chosen:** No reservation table. Checkout decrements `inventory.quantity`
  inside the order-creation transaction with a guarded
  `UPDATE … WHERE variant_id = ? AND quantity >= n` per line, in ascending
  variant-id order, rolled back atomically if any line is short. Release is
  the inverse guarded increment, performed only inside a successful
  `pending → cancelled` transition, in the same transaction as that status
  change. `orders.status` is the record that a reservation is held.
- **Rejected alternatives:**
  - A `reservations` table with expiry timestamps and a reconciliation job —
    a second source of truth for stock, plus a cron. Excluded by decision 2
    and unnecessary for SMB scale.
  - Decrementing in the webhook after payment — two buyers can both pay for
    the last unit; the refund/oversell path is worse than holding stock
    briefly.
  - Reserving at add-to-cart — contradicts the PRD rule and would let
    abandoned carts starve inventory.
  - Application-level "read quantity, compare, then write" — the classic
    race; the database-level guard is the only reliable check.
  - Soft reservations using `available = quantity - reserved` columns — same
    complexity as a reservation table with no benefit here.
- **Implications:** Stock is unavailable during payment (bounded by session
  expiry, targeted at ~30 minutes; UNCERTAIN: verify in Stripe docs). A
  crash between the order commit and the Stripe call can strand a
  reservation; no cron can reclaim it, so Phase D admin cancellation is the
  manual backstop. The existing `adjustQuantity` cannot
  be reused as-is inside checkout because it opens its own transaction;
  Inventory gains transaction-aware `reserveStock`/`releaseStock` functions
  that reuse its guarded-UPDATE semantics. Tests must exercise genuinely
  concurrent checkouts (using `src/test/concurrency.ts`) and assert both the
  API outcomes and final `inventory.quantity`.
- **Status:** accepted

## DEC-033: DB-backed carts keyed by `user_id` or a hashed guest token; lazy merge on sign-in

- **Date:** 2026-10-27
- **Context:** Carts must work for guests and persist for customers across
  devices. Decision 3 requires `carts`/`cart_items`, a random token in an
  httpOnly cookie for guests, and a merge on sign-in, with prices read live
  and never stored.
- **Chosen:** Two tables. A cart is owned by exactly one of `user_id` or a
  SHA-256 hash of a 32-byte cookie token (`num_nonnulls = 1`; unique index on
  `user_id`, where `NULL`s are distinct). The raw token exists only in the
  httpOnly `SameSite=Lax` cookie. Merge is lazy in the cart service: any cart
  operation with a session and a guest cookie adopts the guest cart when the
  customer has none, or sums quantities per variant into the customer cart
  and deletes the guest cart. Both carts are locked in ascending id order.
  Cart lines store `variant_id` + `quantity` only; display prices and totals
  are computed live from `variants.price`.
- **Rejected alternatives:**
  - Cookie-only cart (signed payload of items) — no DB, but size limits, no
    cross-device persistence, unreliable merge, and a second cart
    representation.
  - Redis/session-store cart — DEC-013 excludes Redis from the Core Release.
  - Merging in a better-auth hook — couples cart behavior to auth-library
    internals and misses sign-in paths not routed through that hook. Lazy
    resolution works for every request regardless of how the session was
    created.
  - Storing `unit_price` in `cart_items` — creates the exact stale-price
    divergence the decision forbids; live reads are one join.
  - One cart per browser session — duplicates carts for the same customer and
    complicates merging.
- **Implications:** Every cart render costs one Cart query joining live
  variant/product data. A stale cookie after a merge is harmless and
  disappears on the next response that can set cookies (route handlers;
  Server Components cannot). Two concurrent first-add requests can create two
  guest carts and lose one cookie's items — rare, accepted. Carts have no
  automatic expiry in V1, so abandoned guest carts accumulate.
- **Status:** accepted

## DEC-034: Immutable order snapshot, sequence-based order number, guest access token

- **Date:** 2026-10-27
- **Context:** Order history must remain correct after prices change,
  products are renamed, or variants are retired. Guests must be able to view
  their order without an account. Decision 4 requires an immutable snapshot,
  a nullable `user_id`, an unguessable access token, and a human-readable
  order number.
- **Chosen:** `orders` + `order_items` copy product name, SKU, option label,
  unit price, quantity, email, shipping address, subtotal, shipping, and
  total at creation. Order number comes from a PostgreSQL sequence
  (`order_number_seq`), displayed as `ORD-1001`. Guest orders get a 32-byte
  random `access_token`; customer orders do not. The order page authorizes
  either by session ownership (`orders.user_id = session.user.id`) or by
  `(order_number, access_token)`; every other case returns 404. Prices are
  integer minor units; currency comes from config (DEC-020).
- **Rejected alternatives:**
  - Reading names/prices live from Catalog — history would change silently
    and break when a variant is deleted.
  - A JSONB line-items blob on `orders` — no per-item constraints or
    indexes, and Phase D admin item queries would be worse; relational rows
    cost little here.
  - Requiring an account to view an order — contradicts guest checkout and
    the PRD.
  - HMAC-signed stateless token — needs key management and cannot be revoked
    per order; a random DB value is simpler and revocable.
  - Storing only the token hash — the raw token must be re-sent in the
    confirmation email after payment (a different request), so hashing would
    force regeneration at payment time or a second secret store, and
    regeneration would invalidate the first link. Accepted trade-off: the
    token is stored raw in `orders`; it is a per-order read capability, not
    an account credential.
  - Order id as the public number — a UUID is not human-readable over the
    phone.
  - Deriving the order number from a random string — less usable for support
    than a sequence; the access token, not the number, is the secret.
- **Implications:** `order_items.variant_id` is RESTRICT, so a variant with
  order history cannot be hard-deleted (DEC-018). A paid order can never have
  its email/address/items edited. Automatic account linking by email
  (claiming a guest order after signup) is not done in Phase C. The token in
  a URL requires no-referrer/noindex and must stay out of logs; tokens are
  valid indefinitely unless a future decision adds expiry. Changing the
  currency later is a real migration (DEC-020).
- **Status:** accepted
- **Addendum (2026-11-09):** DEC-052 supersedes the "automatic account
  linking by email is not done" clause: a guest order may be claimed by a user
  whose `emailVerified` flag is true. The access token and its validity are
  unchanged.

## DEC-035: Webhook idempotency via a processed-event table claimed in the state-change transaction

- **Date:** 2026-10-27
- **Context:** Stripe delivers webhooks at least once, out of order, and
  retries failures (UNCERTAIN: verify in Stripe docs). Decision 5 requires
  processed event IDs in a table, with duplicates rejected before any state
  change. `modules.md` places idempotency in Checkout's order-creation path.
- **Chosen:** `stripe_events` with a unique `provider_event_id`, owned by
  Payments as a payment record. The webhook handler verifies the signature
  first (Payments, outside any transaction), then Checkout opens one
  transaction that (1) inserts the event with `ON CONFLICT DO NOTHING`,
  (2) returns 200 immediately if no row was inserted, (3) locks the order and
  applies the transition. If the transaction rolls back, the claim rolls back
  too, so Stripe's retry can genuinely reprocess. Unknown event types are
  recorded and acknowledged. Transient failures return 5xx so Stripe retries;
  invalid signatures return 400.
- **Rejected alternatives:**
  - In-memory or Redis dedupe — DEC-013 excludes Redis; memory dies with the
    process and does not survive multiple instances.
  - Relying only on status guards — handles duplicate transitions but cannot
    distinguish a replay from a legitimate second event, leaves no audit
    trail, and does not protect non-status side effects such as the
    confirmation email.
  - Marking the event processed before applying the change in a separate
    transaction — a crash in between permanently loses the event.
  - Applying the change first and recording afterwards — a crash or a retry
    can duplicate side effects.
  - Stripe event id as the table's UUID primary key — would be a second
    documented exception to the UUID-PK convention; a unique external column
    keeps the convention.
- **Implications:** The Stripe event insert shares the transaction with
  order/inventory work, so webhook transactions are short and contain no
  network calls. `stripe_events` grows without cleanup (no cron). Dedupe is
  per event id, not per order, so out-of-order events rely on the state
  machine's guards. Payment capture after a cancellation is logged as a
  reconciliation error rather than silently handled.
- **Status:** accepted

## DEC-036: Cart/checkout mutations through thin Route Handlers; reads through Server Components

- **Date:** 2026-10-27
- **Context:** DEC-008/DEC-027 make Route Handlers the backend API layer,
  while DEC-030 keeps SSR reads out of HTTP. Decision 6 requires cart and
  checkout mutations to be thin Route Handlers. The cart must work for
  guests, so session-based protection cannot gate the whole surface.
- **Chosen:** Mutations only: `POST /api/cart/items`, `PATCH` and `DELETE
  /api/cart/items/[variantId]`, `POST /api/checkout`, and the public
  `POST /api/webhooks/stripe` (signature-authenticated, not
  session-authenticated). Cart pages, checkout pages, and order pages are
  Server Components calling the Cart, Checkout, and Orders services directly.
  No `GET /api/cart`, no cancel endpoint. Handlers authenticate nothing for
  guest routes; they validate input, resolve the cart from the session or
  cookie, and delegate. Ownership is enforced in services.
- **Rejected alternatives:**
  - A full REST cart API including `GET /api/cart` — a second read contract
    with no client consumer (DEC-030).
  - Server Actions for cart/checkout mutations — diverges from the documented
    API layer and is harder to verify at the HTTP boundary; also awkward for
    a guest cookie + JSON response flow.
  - Protecting `/api/cart` and `/api/checkout` in middleware — guest
    checkout is a hard requirement (PRD §3, §6); auth must not be the gate.
  - A `POST /api/checkout/cancel` endpoint — cancellation is driven by the
    Stripe expiry webhook; a GET return page must not mutate state. The
    cancel page is informational.
  - A public `GET /api/cart` used by a header badge — adds a client fetch and
    a second price-total path for a cosmetic count. V1 links to the cart page
    instead.
- **Implications:** Client components call the routes with `fetch` and update
  from the returned cart resource. The webhook route must read the raw
  request body; `parseBody` must not touch it. Adding a client-side cart read
  or a header badge later is additive. Route handlers are the only place that
  set/clear the guest cookie.
- **Status:** accepted

## DEC-037: Re-checkout supersedes a pending order

- **Date:** 2026-10-27
- **Context:** A pending order holds reserved stock until its Stripe session
  expires, and the one-pending-order-per-cart guard would block a customer
  who leaves the Stripe page and retries.
- **Chosen:** When `POST /api/checkout` finds a pending order for the cart,
  Payments first expires the old Stripe session through the Stripe API; only
  after Stripe confirms the session is expired does Checkout cancel the old
  order, release its stock (guarded status transition, same rules as
  DEC-032) and create the new order. If Stripe reports the session already
  completed, or the expire call fails, return 409 "payment in progress" and
  change nothing. If the pending order has no `payments.provider_session_id`,
  let `SESSION_TTL` be the lifetime we pass to Stripe as the session expiry
  (30 minutes; UNCERTAIN: verify in Stripe docs the minimum allowed
  `expires_at`). If `now - orders.created_at < SESSION_TTL + 5 minutes`,
  return 409 "payment in progress" and change nothing (a session may exist
  whose id was not persisted). Otherwise any session for that order has
  expired by Stripe's own clock, so Checkout cancels the old order and
  releases its stock through the guarded status transition, then proceeds.
  Age is measured with the database clock. `SESSION_TTL` is one constant in
  the payments module configuration, never duplicated.
  The order is Stripe first, local second, so a customer can
  never pay for an order we already cancelled. The later
  `checkout.session.expired` webhook is a no-op via the status guard.
  UNCERTAIN: verify in Stripe docs that an open Checkout Session can be
  expired via the API and what error is returned if it already completed.
  The old order's payment becomes `expired`. T1 re-checks for a pending
  order after taking the cart row lock and returns 409 "checkout in
  progress" if one exists, so two simultaneous checkouts cannot create two
  pending orders for one cart.
- **Rejected alternatives:**
  - Reusing the existing session URL — the cart may have changed, totals
    would mismatch, and the URL would need storing.
  - Waiting for expiry — the cart is locked for the session lifetime.
  - Cancelling locally first — creates the pay-after-cancel case: money can
    be captured for an order already cancelled.
- **Implications:** Re-checkout costs one Stripe API round-trip before any
  local change. A 409 leaves the old pending order and its reservation
  untouched; the customer can retry after the webhook settles the payment.
  The old order remains `cancelled` for audit. Orders stranded in the crash
  window are reclaimed lazily only when the same cart checks out again; an
  order whose customer never returns stays stranded until Phase D admin
  cancellation (consistent with DEC-032). No schema change: `orders`,
  `payments`, and `stripe_events` already carry what this needs.
- **Status:** accepted

---

## DEC-038: Webhook verifies amount and currency before marking an order paid

- **Date:** 2026-11-05
- **Context:** A completed Stripe session must correspond to the order we
  created. A session can complete with an amount or currency that does not
  match the order total we stored.
- **Chosen:** `processPaymentEvent` marks an order paid only when the event's
  `amount_total` equals `orders.total` and the lowercased event currency
  equals the configured currency; a null amount or currency counts as a
  mismatch. On a mismatch the order stays `pending`, stock stays reserved,
  nothing is marked paid, and a fixed "Reconciliation required" message is
  logged (no ids or payloads).
- **Rejected alternatives:**
  - Trusting the session blindly — a wrong amount would be marked paid.
  - Marking paid and flagging for review — wrongly priced orders would ship.
- **Implications:** Money may be captured for an order that stays pending. V1
  has no alerting, so Phase D admin tooling must surface these cases; manual
  resolution happens through the provider dashboard.
- **Status:** accepted

---

## DEC-039: Order history lists purchases only, newest first, capped

- **Date:** 2026-11-05
- **Context:** The customer order-history page must show purchases, not every
  row the order table holds.
- **Chosen:** `listOrdersForUser` returns the paid, shipped and delivered
  orders of the signed-in user, newest first, limit 50 (clamped 1..100), item
  counts aggregated in the same query; pending and cancelled orders are
  payment attempts and are never listed; guest orders are not linked to a
  later account (DEC-034).
- **Rejected alternatives:**
  - Listing every status — shows abandoned payment attempts.
  - Matching guest orders by email — identity-claim risk.
  - Unbounded lists.
- **Implications:** No pagination in V1; a customer with more than 50 orders
  sees the newest 50.
- **Status:** accepted
- **Addendum (2026-11-09):** DEC-052 supersedes the "matching guest orders by
  email" rejection for the verified-email case only. Unverified users still
  claim nothing.
 


---

## DEC-040: Phase D Admin architecture, page-level RBAC guard, and deferral of Collections

- **Date:** 2026-11-06
- **Context:** Phase D requires an Admin UI over Catalog, Inventory, Orders, and
  Customers. `src/proxy.ts` only checks that a session cookie exists on
  `/admin/*`. Next.js App Router layouts do not prevent child pages from
  executing in parallel. Also, `collections` was listed in early docs without a
  schema table or concrete vertical requirement.
- **Chosen:**
  1. Collections are deferred to the Enhancement Backlog; V1 organizes products
     via hierarchical `categories`.
  2. Following DEC-030 and DEC-036, Admin Server Components read data directly
     from module services, while all Admin mutations go through thin Route
     Handlers under `/api/admin/*` guarded by `requireAdmin()`.
  3. Every Admin Server Component page AND the Admin layout independently call
     `authorizeAdminPage(callbackPath)`: unauthenticated requests redirect to
     `/sign-in?callbackUrl=<encoded path>`, authenticated non-admin
     (`role !== "admin"`) requests receive a rendered 403 Forbidden view
     (`<AdminForbidden />`) without executing any admin service queries, and
     admin requests proceed.
- **Rejected alternatives:**
  - Layout-only guard: Next.js App Router renders pages and layouts concurrently;
    a layout guard alone cannot prevent a child Server Component page from
    executing its data fetching queries before the layout rejects the request.
  - Client-side admin dashboard (SPA): loses server-side rendering, introduces
    large client bundles, and requires duplicate REST read APIs.
  - Keeping Collections in Core V1: adds unnecessary schema and UI complexity
    before basic category-based browsing is even operating in the admin.
- **Implications:** Every admin Server Component page must start with
  `const auth = await authorizeAdminPage(path); if (!auth.authorized) return <AdminForbidden />;`.
  This guarantees zero admin service queries execute on unauthorized visits.
- **Status:** accepted
- **Addendum (2026-11-11):** DEC-044 re-introduces and implements Collections immediately in Enhancement Backlog Step 2A, superseding the deferral here. Additionally, DEC-048 creates a read-only exception to the Admin service boundary, allowing the dashboard service to issue raw aggregate SQL queries directly against module tables (orders, users, products) to minimize database round trips.

---

## DEC-041: Signed Cloudinary uploads for admin product images

- **Date:** 2026-11-06
- **Context:** Product CRUD requires attaching images stored in Cloudinary
  (DEC-009), while a full Media Library UI is in the Enhancement Backlog
  (`scope.md`). Cloudinary API secrets must never be exposed to the browser.
- **Chosen:** Admin product forms upload images directly from the browser to
  Cloudinary using short-lived signed upload parameters generated by
  `POST /api/admin/uploads/signature` (guarded by `requireAdmin()`), then
  persist the returned `cloudinary_public_id`, `url`, `alt_text`, and
  `sort_order` via the existing `POST /api/admin/products/[id]/images` endpoint.
- **Rejected alternatives:**
  - Uploading images through the Next.js server to Cloudinary: buffers binary
    multipart form data on the server, increasing memory usage and execution
    duration, which is especially problematic in serverless environments.
  - Unsigned Cloudinary uploads: allows anyone who discovers the upload preset
    to upload arbitrary assets to the store's Cloudinary account.
- **Implications:** Server keeps API secrets secure while offloading upload
  bandwidth directly to Cloudinary. Requires `POST /api/admin/uploads/signature`
  to generate cryptographic HMAC signatures using `CLOUDINARY_API_SECRET`.
- **Status:** accepted

---

## DEC-042: Admin order status transitions and pending order cancellation

- **Date:** 2026-11-06
- **Context:** Phase D requires order fulfillment (`paid -> shipped -> delivered`)
  and a manual backstop to cancel pending orders holding reserved stock
  (DEC-032, DEC-037). Refunds are out of scope for V1.
- **Chosen:** Admins can transition `paid -> shipped` and `shipped -> delivered`
  via guarded row-locked updates (`SELECT ... FOR UPDATE`). Admins can cancel
  any `pending` order regardless of age via
  `POST /api/admin/orders/[orderNumber]/cancel`: if
  `payments.provider_session_id` exists, Payments first calls
  `expireCheckoutSession(sessionId)`. If Stripe reports the session is already
  `completed`, return `409 Conflict` ("Order payment has already completed and cannot be cancelled.")
  and do not release stock. Once expired (or immediately if
  `provider_session_id` is null), Checkout runs the guarded
  `pending -> cancelled` transition, releases reserved stock once, and marks the
  payment `expired` in one transaction.
- **Rejected alternatives:**
  - Cancelling orders without contacting Stripe: risks capturing payment after
    stock was released back to inventory.
  - Automatic cron-based cancellation of stranded orders: explicitly rejected in
    DEC-032 and DEC-037 to avoid background infrastructure/queues in Core V1.
  - Allowing cancellation of paid orders: would require automated Stripe refund
    flows and stock return decisions, which are explicitly out of scope for V1.
- **Implications:** Admins have a safe, race-free operational tool to release
  stranded reservations without risking inventory inconsistency or unrecorded
  payments.
- **Status:** accepted

---

## DEC-043: Storefront product sorting and deterministic ordering

- **Date:** 2026-11-07
- **Context:** Storefront product listing previously only supported fixed ordering:
  newest first (`created_at DESC, id DESC`), or relevance (`ts_rank DESC, created_at DESC, id DESC`)
  when a search query `q` was present. Enhancement Backlog Step 1a requires adding
  user-selectable product sorting (`newest`, `price-asc`, `price-desc`, `relevance`)
  accessible via no-JS GET forms while preserving existing defaults, deterministic
  pagination, and SEO invariants.
- **Chosen:**
  - Whitelist enum: `newest`, `price-asc`, `price-desc`, `relevance` defined in
    `STOREFRONT_SORT_OPTIONS` and validated by `storefrontSortSchema`.
  - Default ordering: when `sort` is omitted, defaults preserve prior behavior exactly
    (`newest` when `q` is absent, `relevance` when `q` is present). An explicit `relevance`
    sort without `q` gracefully falls back to `newest` without error.
  - Price ordering: sorts by the minimum variant price aggregate (`agg.minPrice`) in
    `asc` or `desc` direction.
  - Deterministic pagination: all sort orders append `created_at DESC, id DESC` as
    deterministic tiebreaks, guaranteeing no duplicated or skipped products across paginated pages
    even when prices are identical.
  - URL parameter semantics: empty strings represent absent sort parameters; duplicate
    or malformed sort parameters are dropped, set `ignored = true` (triggering an informative notice),
    and safely degrade to default ordering while valid sibling filters remain active.
  - Shared GET filter form: a sort `<select name="sort">` is added to `FilterForm`. Submissions
    omit `page` (resetting pagination to page 1) and preserve active filters along with `q` via a hidden input.
  - SEO preservation: sorted URLs are treated as filtered parameter variations under
    `hasActiveFilters`, applying `robots: { index: false, follow: true }` and pointing
    canonicals to the clean base path (`/products` or `/categories/[slug]`) to prevent duplicate indexing.
- **Rejected alternatives:**
  - Client-side JavaScript sorting: rejected to maintain the established no-JS accessible GET form architecture.
  - In-memory array sorting after database fetch: rejected because pagination limits and offsets require
    database-level ordering over the entire match dataset.
  - Separate sort form decoupled from filters: rejected because submitting one would clear the other
    unless client script or complex state synchronization was introduced.
- **Implications:** Storefront listing and category browsing provide flexible, stable sorting
  for shoppers. Any future sort dimensions (e.g. popularity, ratings) must follow the same
  tiebreak structure and SEO canonical/noindex protections.
- **Status:** accepted

---

## DEC-044: Collections data model, CASCADE foreign key policy, and atomic replacement

- **Date:** 2026-11-07
- **Context:** Enhancement Backlog Step 2A introduces Collections — curated, manually
  ordered product groups (e.g., "Summer Picks", "Staff Favorites"). Unlike categories,
  which represent a hierarchical taxonomy where every product must belong to at least
  one category (DEC-018, DEC-019), collections are optional, orthogonal groupings.
  We must decide the schema, deletion cascading policy, product membership replacement
  semantics, and batch limits.
- **Chosen:**
  - `collections` table: `id` (UUID PK default random), `name` (text, not null), `slug`
    (text, not null, unique), `description` (text, nullable), `is_published` (boolean,
    not null, default false), `created_at`, `updated_at`.
  - `collection_products` join table: `collection_id` (FK -> `collections.id`, `ON DELETE CASCADE`),
    `product_id` (FK -> `products.id`, `ON DELETE CASCADE`), `sort_order` (integer, not null,
    default 0), `created_at`. Composite PK `(collection_id, product_id)`, with indexes on
    `(collection_id, sort_order)` and on `product_id`.
  - Foreign key deletion semantics:
    - `collection_id` uses `CASCADE`: deleting a collection deletes its membership rows
      without deleting or affecting the member products.
    - `product_id` uses `CASCADE` (contrasting with `product_categories`' `RESTRICT` in DEC-018):
      categories enforce a strict domain invariant that every published product must have
      at least one category, requiring `RESTRICT` to prevent silent orphan status. Collections
      are optional groupings with no minimum requirement; deleting a product cleanly and
      safely purges its membership rows across all collections without blocking product deletion.
  - Slug normalization & validation: identical to categories (`slugSchema`), disallowing
    consecutive hyphens or non-lowercase alphanumeric characters, with uniqueness enforced
    at the database level.
  - Membership replacement (`setCollectionProducts`): atomic replacement of a collection's
    membership in a single transaction (`DELETE FROM collection_products WHERE collection_id = $1`
    followed by multi-row insert with `sort_order = array_index`), validated against duplicates
    and nonexistent product IDs.
  - Batch size cap: maximum 200 products per collection enforced at the validation layer to
    prevent unbounded payload sizes, excessive transaction lock durations, and UI performance
    degradation.
  - Draft product membership: unpublished or draft products may be assigned to collections by admins,
    allowing pre-launch staging; the storefront listing layer guarantees draft products remain
    hidden from public view via `purchasableCondition()`.
- **Rejected alternatives:**
  - `RESTRICT` on `product_id`: rejected because collections are optional marketing groups;
    forcing an admin to manually remove a product from every collection before deleting it creates
    high operational friction without any domain integrity benefit.
  - Incremental item addition/removal endpoints (`POST /items`, `DELETE /items/:id`): rejected in favor
    of atomic full-list replacement, which avoids state drift, race conditions during reordering,
    and simplifies drag-and-drop admin UI integration.
  - Unbounded collection size: rejected to ensure predictable transaction performance and avoid
    excessive memory usage during batch inserts.
- **Implications:** Admin operations have a simple, race-free mechanism to curate collections.
  Hard-deleting products automatically cleans up join references. Storefront queries can efficiently
  filter by collection and sort by `sort_order`.
- **Status:** accepted

---

## DEC-045: Storefront collection filtering, featured sorting, and fallback semantics

- **Date:** 2026-11-07
- **Context:** With Collections added in Step 2A, the storefront listing query must support
  filtering by `collectionSlug` and sorting by manual curation order (`sort_order`). We must
  establish how `featured` sort integrates with existing `STOREFRONT_SORT_OPTIONS` (DEC-043),
  what default sort order applies when viewing a collection, and how invalid or missing parameters
  degrade.
- **Chosen:**
  - `collectionSlug` filter: added to `storefrontListQuerySchema` and `listStorefrontProducts`.
    Filters via an inner join on `collection_products` and `collections`, requiring `collections.is_published = true`.
    Composes seamlessly with `q`, `categorySlug`, `minPrice`, `maxPrice`, and `inStock`.
  - Nonexistent / unpublished collections: querying an unknown or unpublished `collectionSlug`
    yields an empty listing result (`items: [], total: 0`) at the service level; 404 HTTP handling
    is deferred to storefront routing in Step 2B.
  - `featured` sort option: added to `STOREFRONT_SORT_OPTIONS` (`["featured", "newest", "price-asc", "price-desc", "relevance"]`).
    When sorting by `featured` within a collection, results are ordered by `collection_products.sort_order ASC, products.created_at DESC, products.id DESC`.
  - Default sort order:
    - When `collectionSlug` is provided and `sort` is omitted, the default order is `featured`.
    - When `collectionSlug` is absent, an explicit `sort=featured` request silently falls back to `newest`
      without error (matching the behavior of `sort=relevance` when `q` is absent in DEC-043).
  - Deterministic tiebreaking: all sorts, including `featured`, maintain `created_at DESC, id DESC`
    to guarantee stable pagination without skipped or duplicate items.
  - Purchasable invariant: products returned under a collection filter must satisfy `purchasableCondition()`
    (`status = 'published'`, `is_disabled = false`, `deleted_at IS NULL`), preventing draft or disabled
    products from leaking to the storefront even if an admin curated them into the collection.
- **Rejected alternatives:**
  - Separate collection-only listing service: rejected because collections should support all existing
    storefront capabilities (search, category filter, price bounds, inStock, pagination) without code duplication.
  - Raising an error when `sort=featured` is requested without `collectionSlug`: rejected to preserve
    the graceful degradation principle established in DEC-043.
- **Implications:** Storefront catalog browsing supports curated merchandise displays out of the box.
  Storefront and category pages in Step 2B can leverage `featured` sorting and `collectionSlug` without
  further service-layer modifications.
- **Status:** accepted

---

## DEC-046: Admin collection editor, storefront collection pages, and SEO visibility rules

- **Date:** 2026-11-07
- **Context:** Enhancement Backlog Step 2B delivers the user-facing admin curation interface
  and storefront browsing pages for Collections (following Step 2A backend in DEC-044, DEC-045).
  We must decide the admin member editor UX and ordering mechanics, product search in curation,
  storefront 404 and empty-state behaviors, canonical/robots metadata rules, and navigation integration.
- **Chosen:**
  - Admin product member editor:
    - Button-based manual reordering (`↑` / `↓` buttons) rather than drag-and-drop: keeps the editor
      completely dependency-free (no drag-and-drop libraries), fully keyboard and touch accessible,
      predictable, and free of bundle bloat.
    - Full-list save: mutations to membership ordering and additions/removals are staged locally in the
      editor and persisted in a single atomic `PUT /api/admin/collections/[id]/products` call, eliminating
      intermediate race conditions and aligning with DEC-044's atomic replacement model.
    - 200 product cap: enforced and visibly displayed in the admin UI (`N / 200 products`) to maintain
      fast browser rendering and predictable payload sizes.
    - Soft-deleted product handling: soft-deleted products are omitted from `getCollectionAdmin` and
      excluded from `productCount` in `listCollectionsAdmin`. The admin member list displays active status
      and disabled badges for all curated items.
    - Admin product search: `listProducts` and `GET /api/admin/products` support an optional `q` parameter
      for case-insensitive product name matching, powering the in-editor product picker.
  - Storefront collection pages:
    - `/collections`: index page displaying all published collections with descriptions and links; renders
      clean empty state when none exist.
    - `/collections/[slug]`:
      - 404 behavior: unknown slugs and unpublished collection slugs both trigger `notFound()`, returning
        an identical 404 status without leaking the existence of draft collections.
      - Default ordering: viewing a collection defaults to `featured` sort order (`collection_products.sort_order ASC, created_at DESC, id DESC`).
      - Sort dropdown scoping: the `featured` option is offered in the `<select name="sort">` dropdown
        exclusively on collection pages; `/products` and `/categories/[slug]` do not present `featured` in
        the dropdown and silently degrade `sort=featured` URLs to `newest` (DEC-045).
      - Default option label: displays `"Default (featured)"` on collection pages, `"Default (relevance)"`
        when `q` is active, and `"Default"` on standard category and product pages.
  - SEO & Canonical policy:
    - Clean `/collections/[slug]` URLs self-canonicalize to their clean path.
    - Filtered or sorted URL variants receive `robots: { index: false, follow: true }` and canonicalize
      to the clean collection path (mirroring category SEO in DEC-004 and DEC-043).
    - Empty collections: a published collection with zero purchasable products renders an empty state
      and receives `robots: { index: false, follow: false }` to prevent indexing thin/empty pages.
    - Out-of-bounds pagination pages canonicalize to page 1.
  - Sitemap: `/collections` and every published collection URL from `listPublishedCollections()` are included;
    draft/unpublished collections are strictly excluded.
  - Navigation: `SiteHeader` queries `listPublishedCollections()` and conditionally displays the Collections
    nav link only when at least one published collection exists, avoiding broken or empty navigation destinations.
- **Rejected alternatives:**
  - Client-side drag-and-drop library (e.g. `dnd-kit`, `react-beautiful-dnd`): rejected to maintain zero
    new external dependencies, avoid heavy client JS bundle overhead, and ensure robust cross-device accessibility.
  - Per-item incremental API calls (`POST /products/:id`, `DELETE /products/:id`): rejected in favor of
    staged full-list save to prevent inconsistent intermediate ordering states and avoid chatty networks.
  - Offering `featured` in the global sort dropdown on `/products`: rejected because "featured" has no
    meaningful global sort criteria without a collection context, where it would be an alias for `newest`.
- **Implications:** Merchandisers have an intuitive, accessible curation tool in the admin panel.
  Storefront shoppers experience curated product displays with clean SEO and stable navigation.
- **Status:** accepted

---

## DEC-047: Content module ownership, singleton homepage schema, and safe storefront presentation

- **Date:** 2026-11-08
- **Context:** Enhancement Backlog Step 3 introduces admin-editable homepage content.
  The storefront home page previously relied on static copy hardcoded from `siteConfig`
  (DEC-020). Store operators require the ability to customize the hero banner heading,
  subheading, and call-to-action (CTA) link, as well as curate a prioritized list of
  featured collections displayed prominently on the home page. We must decide module
  ownership, table structure, transaction semantics, URL security policies, collection
  limits, and why complex CMS abstractions or image uploads are rejected.
- **Chosen:**
  - Content module ownership:
    - A dedicated, lightweight `content` domain module (`src/modules/content/`) owns
      storefront editorial copy and homepage merchandising.
    - Admin orchestrates Content through thin Route Handlers (`GET` and `PUT /api/admin/homepage`),
      maintaining the rule that Admin owns no domain data itself.
    - Content depends on Catalog strictly through Catalog's existing public service interfaces
      (`listCollectionsAdmin`, `assertCollectionExists`, `listPublishedCollections`,
      `listStorefrontProducts`); it never issues raw database queries against Catalog tables.
  - Data model & constraints:
    - `homepage_content` table: enforced singleton via smallint primary key `id DEFAULT 1`
      with a CHECK constraint `id = 1`. Contains `hero_heading` (text, not null),
      `hero_subheading` (text, nullable), `cta_label` (text, nullable), `cta_href` (text, nullable),
      and `updated_at`. A table-level CHECK constraint guarantees `cta_label` and `cta_href`
      are either both null or both non-null.
    - `homepage_featured_collections` table: composite association with `collection_id`
      (primary key, FK -> `collections.id` ON DELETE CASCADE) and `sort_order` (integer).
      Enforced to a maximum of 4 collections at the service validation layer.
  - Defaults fallback & non-breaking storefront behavior:
    - When no database row exists in `homepage_content`, `getHomepageContentAdmin()` and
      `getHomepageForStorefront()` fall back to `siteConfig.name` and `siteConfig.description`.
    - With no saved row, the storefront home page renders markup character-for-character
      identical to its original hardcoded state.
  - URL safety & CTA validation:
    - `cta_href` strictly allows only relative same-origin paths starting with a single `/`
      (verified against `safeRedirectTarget`), or external `https://` URLs with a valid hostname.
    - Input containing whitespace, control characters, protocol-relative syntax (`//...`),
      `javascript:`, `data:`, `http:`, or backslash evasions is rejected at validation time.
  - Merchandising curation & presentation:
    - Atomicity: `updateHomepageContent` updates the singleton row and replaces the featured
      collection list within a single database transaction (`DELETE` followed by batch `INSERT`).
    - Collection cap: capped at 4 featured collections to protect storefront latency and maintain
      a focused editorial layout.
    - Draft staging vs public display: unpublished collections may be curated by admins
      (displaying a "Not published" badge in admin), but storefront queries silently filter
      them out via `listPublishedCollections()`.
    - Silent empty collection omission: featured collections with 0 purchasable products are
      silently skipped during storefront rendering, preventing thin/empty sections.
    - Parallel fetching: storefront product queries for featured collections run in parallel
      (capped at 4 queries of `pageSize: 8`).
- **Rejected alternatives:**
  - CMS / Block / Section builder: rejected under YAGNI and Simplicity First. A generic block
    tree or CMS creates excessive schema complexity, layout thrashing, and unneeded administrative
    overhead for SMB operators whose core requirement is simply hero banner copy and featured collections.
  - Hero image upload: rejected to avoid introducing media asset management pipelines, responsive
    art direction complexities, and storage dependencies ahead of a dedicated media manager (Enhancement Backlog).
  - Storing homepage content in a JSON key-value settings table: rejected in favor of an explicit
    singleton relational table with database-enforced CHECK constraints and typed columns.
  - Client-side drag-and-drop: rejected in favor of accessible up/down (`↑` / `↓`) buttons,
    mirroring DEC-046.
- **Implications:** Merchandisers can update hero banners and highlight collections with zero code
  deployments, safe URL guarantees, and instant storefront reflection. The home page remains fast
  with bounded query counts and deterministic fallbacks.
- **Status:** accepted

---

## DEC-048: Basic admin analytics — totals only, rolling windows, read-only ownership

- **Date:** 2026-11-08
- **Context:** Enhancement Backlog Step 4 requires basic admin analytics.
  `scope.md` limits this step to totals — no charts, graphing libraries,
  exports, per-product reports, or top-sellers. The existing dashboard already
  shows status-based order totals, low-stock inventory, and recent orders; the
  new metrics must extend it without changing or duplicating those.
- **Chosen:**
  - **Money-collected statuses:** `paid`, `shipped`, `delivered` — the exact
    set from `orderStatusEnum`. `pending` and `cancelled` are payment attempts,
    not sales. `expired` is a `payment_status`, not an order status, and is
    therefore not part of this definition.
  - **Revenue:** `SUM(orders.total)` in integer minor units, counted by
    `orders.paid_at`. `orders.total` includes shipping by schema invariant
    (`total = subtotal + shipping_total`), so revenue is labelled
    “Revenue (incl. shipping)” in the UI. All amounts stay in minor units in
    the service; only the UI formats them via `formatPrice`.
  - **Windows:** rolling from `now`, inclusive lower bound — last 7 days is
    `paid_at >= now - 7 days`, last 30 days is `paid_at >= now - 30 days`,
    all time is every money-collected row with a non-null `paid_at`. No
    calendar bucketing, day boundaries, timezone conversion, or DST handling.
  - **Order count:** the same status and window filters as revenue.
  - **Average order value (AOV):** `revenue / orderCount` in minor units;
    `null` when `orderCount` is 0, so the service never divides by zero. AOV
    may be fractional and is rounded only by the display formatter.
  - **Customers:** total registered customers is `users.role = 'customer'`
    (admins excluded); new customers use `users.created_at >= now - 7/30 days`
    with the same inclusive rolling windows. This reads the `users` table
    because Customers owns no tables in V1 (`modules.md`); Admin already
    depends on Authentication & Access, and the existing dashboard service
    reads module tables directly.
  - **Catalog:** all counts exclude soft-deleted products
    (`deleted_at IS NULL`). Total is every remaining product; published and
    draft use `products.status`; disabled uses `products.is_disabled`.
    `disabled` is an independent flag (DEC-015), so a disabled product is also
    counted in published or draft as applicable.
  - **Deterministic tests:** `getAdminDashboardMetrics(executor = db, now = new
    Date())` accepts an injectable `now`; the executor stays first so existing
    callers/tests are unchanged.
  - **Query shape:** one aggregate query over `orders` supplies every
    order-based number (existing totals plus all three sales windows) using
    `FILTER` clauses. Customers and catalog each use one aggregate query.
    Low-stock inventory and recent orders keep their existing queries. This
    avoids multiplying Neon round trips per metric/window.
  - **Ownership:** Admin remains a read-only orchestrator and owns no tables.
    Analytics are derived at read time from Orders, Customers, and Catalog
    data; no analytics table, counter cache, materialized view, or scheduled
    aggregation is introduced. This resolves the open question in
    `modules.md`.
  - **Null `paid_at` policy:** `orders.paid_at` is nullable in the schema, but
    the only production transition into a money-collected status
    (`markOrderPaid`) sets `paid_at` atomically with `status`. A live-data
    check on the development database branch found no money-collected rows
    with `null paid_at`; production was not checked. Windowed sales
    explicitly require `paid_at IS NOT NULL`; they never fall back to
    `created_at`, because payment time is the event being measured. The
    existing `totalPaidRevenue` remains status-based and unchanged.
  - **No charts / no top-sellers / no exports:** totals only, per `scope.md`.
    They would add a dependency, UI surface, and product-attribution decisions
    without a current requirement.
- **Rejected alternatives:**
  - Charting or dashboard libraries — out of scope for this step and add
    client bundle/dependency weight for information the totals already convey.
  - Per-product, per-category, or top-seller reports — require
    `order_items` grouping and decisions about variant/refund/partial-period
    attribution that are not in scope.
  - Separate aggregate queries per window — more Neon round trips for data
    one `FILTER`-based aggregate can return.
  - Calendar-day or timezone-based windows — the requirement is explicitly
    rolling; calendar buckets introduce timezone/DST policy with no current
    consumer.
  - Using `created_at` as the revenue date — an order can be created long
    before payment; `paid_at` is the moment money was collected.
  - A persisted analytics table, counter cache, or materialized view — a second
    source of truth and write-path complexity with no measured scalability
    need at SMB scale.
  - Counting pending/cancelled orders as sales — they are attempts, and would
    overstate revenue.
- **Implications:** Metric definitions now live in `dashboard-service.ts` and
  this decision; future analytics work must reuse them rather than redefining
  “revenue” or “customer”. The orders aggregate has no supporting
  `(status, paid_at)` index today (only user/cart indexes exist), so it scans
  `orders`; that is a reported finding, not fixed here under the
  no-schema-change constraint. AOV is fractional in the service and formatted
  only at the edge. `orders.paid_at` is not schema-enforced as non-null for
  money-collected statuses; if another write path is ever added, enforce the
  invariant (constraint or guarded write) before relying on analytics.
- **Status:** accepted

---

## DEC-049: Low-stock dashboard list — purchasable variants at or below threshold, uncapped total reported

- **Date:** 2026-11-08
- **Context:** No decision recorded what "low stock" means on the admin dashboard, whether a variant without an `inventory` row is listed, how the capped list relates to the total match count, or how the dashboard differs from `/admin/inventory`. Inventory rows are created lazily (`src/modules/inventory/service.ts` header, modules.md), so a variant can legitimately have no row.
- **Chosen:**
  - **Definition:** low stock = a purchasable variant (`purchasableCondition()`: `status = 'published'`, `is_disabled = false`, `deleted_at IS NULL` — DEC-015) where `coalesce(inventory.quantity, 0) <= coalesce(inventory.low_stock_threshold, 0)`.
  - **Missing inventory row:** counts as quantity 0 / threshold 0 and is listed. The query selects from `variants`, inner joins `products`, LEFT JOINs `inventory`; Catalog never writes the `inventory` table.
  - **Reservations:** `quantity` is already net of reservations (DEC-032: `reserveStock` decrements `inventory.quantity` at order creation; `releaseStock` increments it on cancellation), so nothing is subtracted.
  - **Capped list vs reported total:** rows are ordered by quantity asc, sku asc, and capped at 10 (`LOW_STOCK_LIMIT`); `lowStockTotal` is the uncapped match count from `(count(*) over ())::int` in the same query — no extra round trip, per the DEC-048 rationale of avoiding multiplied Neon round trips.
  - **UI:** `LowStockSection` takes a `total` prop; when `total > variants.length` it renders "Showing {n} of {total}." and a "View all low-stock variants" link to `/admin/inventory?lowStock=true`. The existing "View inventory" link to `/admin/inventory` is unchanged.
  - **Dashboard vs `/admin/inventory`:** the dashboard is purchasable-only; `listAdminInventory` intentionally keeps draft and published products (excluding only soft-deleted ones). The difference is on purpose — draft and disabled products are noise that would crowd the 10 dashboard slots.
- **Rejected alternatives:**
  - Subtracting reserved stock — no such field exists; `quantity` is already net of reservations (DEC-032).
  - Including draft, disabled, or soft-deleted products on the dashboard — noise that crowds the 10 slots.
  - Creating inventory rows when a variant is created — would make Catalog write Inventory's table and break the documented module boundary (Catalog does not depend on Inventory).
  - Strict `<` comparison — contradicts `isLowStock` (`src/modules/inventory/service.ts`) and the storefront `lowStock` flag, and contradicts the inventory page.
- **Implications:** `getAdminDashboardMetrics` and `/admin/inventory` can legitimately show different variant sets; callers must not assume they match. Revisiting the comparison or the draft/disabled exclusion changes the service, `LowStockSection`, and this decision together.
- **Status:** accepted

---

## DEC-050: Customer account navigation, /account page, and password change

- **Date:** 2026-11-09
- **Context:** The storefront header had no sign-in/account/sign-out links,
  `signOut` and `changePassword` were unused anywhere in `src`, and there was
  no `/account` page. Customers needed a persistent entry point to their
  account and order history, plus credential-password management.
- **Chosen:**
  - New async server component `AccountNav` (`src/components/storefront/account-nav.tsx`), rendered by `SiteHeader` beside the Cart link: calls `getSession()`; signed out shows a "Sign in" link to `/sign-in`; signed in shows "Account" (`/account`), "Orders" (`/orders`), and a client `SignOutButton` (`src/components/auth/sign-out-button.tsx`) that posts to better-auth's `/sign-out`, then pushes `/` and refreshes so the server-rendered header reflects the ended session. `SiteHeader` awaits `AccountNav()` so the header stays a synchronous render tree for direct static-markup consumers. No user name/email/id is ever rendered in the header; no admin-specific items.
  - New `/account` page (`src/app/(storefront)/account/page.tsx`, `force-dynamic`, noindex): redirects unsigned visitors to `/sign-in?callbackUrl=%2Faccount` (the same `URLSearchParams` construction as `/orders`); shows read-only name and email, a "View your orders" link, the sign-out button, and — only when `auth.api.listUserAccounts({ headers })` returns an account with `providerId === "credential"` — a `ChangePasswordForm` (`src/components/auth/change-password-form.tsx`) calling `authClient.changePassword({ currentPassword, newPassword, revokeOtherSessions: true })`. Google-only users get a short note that their password is managed by Google and no form. The user id and role are never rendered.
  - `ChangePasswordForm`: current password, new password (`minLength 8`, matching sign-up), and a confirmation with a client-side match check; the library's error message on failure, "Password updated." and cleared fields on success, disabled while submitting.
  - Checkout cancel page comment corrected: it stays state-free, but the storefront shell is request-dynamic in practice because the header reads the session.
- **Rejected alternatives:**
  - Client-side `useSession` in the header — rejected to avoid a session flicker and an extra client request on every page load.
  - Protecting `/account` in `src/proxy.ts` — rejected; the proxy stays `/admin`-only per its documented scope, and page-level redirect matches the established `/orders` pattern.
  - Profile editing (name/email changes), account deletion, session lists — rejected; out of scope under YAGNI.
- **Implications:** Every storefront layout render now reads the session cookie via better-auth's `getSession()` — acceptable for V1; revisit caching if traffic requires it. `/account` is page-level guarded only, so any future `/account/*` API or database paths need their own guard.
- **Status:** accepted
- **Addendum (2026-11-09):** The header and redirect-chain follow-ups below
  refine this entry. See DEC-051.


## DEC-051: Header auth links, admin entry point, Next error rethrowing, and validated callbackUrl chain

- **Date:** 2026-11-09
- **Context:** Follow-up review of DEC-050 found four gaps: the session-read
  catch could swallow Next.js dynamic-rendering signals; signed-out visitors
  had no sign-up entry point; admins had no header shortcut to `/admin`; and
  the auth pages dropped `callbackUrl` between sign-in, sign-up, and
  verify-email.
- **Chosen:**
  - `AccountNav` calls `unstable_rethrow(error)` from `next/navigation` before
    treating a session-read failure as signed out. Next uses thrown errors for
    dynamic rendering, redirects, and not-found; only genuine session failures
    fall through to the signed-out links.
  - Signed out shows both "Sign in" and "Sign up". Signed in shows Account and
    Orders; `session.user.role === "admin"` additionally shows "Admin" linking
    to `/admin`. Customers never see it.
  - Header auth links stay plain (`/sign-in`, `/sign-up`): a Server Component
    has no supported, cheap API for the current pathname, and adding one would
    mean proxy or client-side plumbing not justified by the benefit. The proxy
    thereby remains the only place that appends `callbackUrl` (for `/admin`).
  - New `withSafeCallbackUrl(path, raw)` in `src/lib/utils.ts` wraps
    `safeRedirectTarget`: absent/empty input returns the plain path; a present
    value is reduced to a same-origin path and encoded as `callbackUrl`. The
    sign-in page's "Sign up" link and the sign-up page's "Sign in" links use it.
    Sign-up's `signUp.email` `callbackURL` becomes
    `/verify-email?callbackUrl=<validated>` only when a callback exists,
    otherwise `/verify-email`. The verify-email page renders "Continue" to the
    validated target and keeps its original `/sign-in` link/label when absent.
  - DEC numbering re-checked: DEC-001 through DEC-050 are unique and in order
    (DEC-019a is the only suffixed ID), so DEC-050 needed no renumbering.
- **Rejected alternatives:**
  - A client `usePathname` header component just to add `callbackUrl` — extra
    client JavaScript and a second session representation for a small gain.
  - Trusting non-public pathname headers (`x-invoke-path` and friends) — not a
    supported contract.
  - Always attaching `callbackUrl` to auth-page links — its absence is what
    preserves verify-email's existing `/sign-in` default.
  - Showing Admin to every signed-in user — leaks the admin surface and
    contradicts role-based authorization.
- **Implications:** `unstable_rethrow` is now load-bearing in the storefront
  header; a future refactor must not replace it with a bare catch. The
  callbackUrl chain is only as trustworthy as `safeRedirectTarget`, which is
  now the single point used by every hop. Verify-email reads `searchParams`, so
  it renders per request rather than as a static page.
- **Status:** accepted

---

## DEC-052: Guest order claiming by a verified user-row email

- **Date:** 2026-11-09
- **Context:** DEC-034 and DEC-039 deliberately did not link guest orders to
  an account created later. That leaves a legitimate guest buyer with no order
  history after registering. The missing rule is not *whether* to link, but
  *what evidence* makes a link safe without letting one customer claim
  another's orders.
- **Chosen:**
  - Orders exposes `claimGuestOrdersByEmail(executor, { userId, email })`: one
    `UPDATE orders SET user_id = ... WHERE user_id IS NULL AND
    lower(email) = lower($email) RETURNING id`; the function returns the row
    count. PostgreSQL rejects aggregate functions in `RETURNING` (error 42803),
    so counting the returned rows in application code is the equivalent of the
    intended returned count. Orders calls no Auth or other module; the caller
    supplies the already-trusted identity. `access_token` is never modified.
  - The `/orders` page is the only caller. After `getSession()`, it claims only
    when `session.user.emailVerified === true`. False, undefined, provider
    identity, configuration, and every other signal mean no claim.
  - The claim runs before `listOrdersForUser`, so matching orders appear in the
    same request that claims them.
  - Migration `0005_greedy_shadow_king.sql` adds the partial index
    `orders_guest_email_lower_idx` on `lower(email) WHERE user_id IS NULL`,
    matching the lookup exactly. The Drizzle snapshot was generated by
    `drizzle-kit generate`, not hand-edited.
  - A claimed order keeps its guest `access_token`, so a previously sent guest
    link still authorizes that order alongside the new owner.
- **Rejected alternatives:**
  - Claiming on signup or sign-in without checking verification — an
    unverified address could hijack another person's orders.
  - Treating Google/OAuth provider identity or application config as proof —
    the requirement is the user-row `emailVerified` flag alone.
  - Exact-case email matching — email addresses are case-insensitive; the
    partial index stores `lower(email)` for the same reason.
  - Clearing `access_token` when claiming — breaks guest links already sent and
    is explicitly out of scope for this change.
  - Doing the claim inside Authentication or Checkout — Orders owns the table,
    and the caller is the correct place to decide whether an identity is
    trusted.
- **Implications:** This supersedes the "guest orders are never linked"
  clauses of DEC-034 and DEC-039. Claiming is lazy: it happens on the first
  verified `/orders` visit, not at signup, so a guest order placed after that
  visit is claimed on the next visit. Ownership is append-only for unclaimed
  rows; already-owned orders are never reassigned.
- **Status:** accepted

---

## DEC-053: Sensitive order responses force no-referrer, no-store, and noindex (part 1)

- **Date:** 2026-11-09
- **Context:** Guest order URLs carry an access token (DEC-034) and must not
  leak through `Referer`, shared caches, or search indexes. Page metadata
  already sets `referrer` and `robots`, but metadata is per-page and can be
  missed by new routes; response headers are the enforcement point.
- **Chosen:** `next.config.ts` gains an async `headers()` returning three
  response headers — `Referrer-Policy: no-referrer`, `Cache-Control: no-store`,
  and `X-Robots-Tag: noindex` — for both `/orders/:path*` and
  `/checkout/success`. `:path*` covers the order history page and every order
  detail path. A unit test asserts the exact rules and header values.
- **Rejected alternatives:**
  - Relying only on page metadata — easy to omit on a new page and does not
    control caching.
  - Per-route handlers or middleware — more moving parts for three static
    headers; `next.config.ts` applies them to the whole path prefix.
  - Caching order responses with a short TTL — tokens and order contents must
    not live in shared caches.
- **Implications:** This entry records part 1 only (response-header
  enforcement). Every current and future route under `/orders` inherits the
  headers; a route that needs different semantics must be added deliberately.
  The noindex header reinforces the existing metadata rather than replacing
  it.
- **Status:** accepted

---

## DEC-054: Guest order recovery via a uniform resend-link lookup

- **Date:** 2026-11-09
- **Context:** A guest order is readable only through its tokenized link
  (DEC-034). If the guest loses that link, DEC-052's verified-email claiming
  only helps if they create and verify an account; a guest who does not want
  an account has no recovery path. The recovery endpoint must not become an
  order-number/email enumeration oracle, and Orders must remain a passive data
  owner that does not call Notifications.
- **Chosen:**
  - Migration `0006_jazzy_metal_master.sql` adds nullable
    `orders.link_sent_at timestamptz`. It is null until the first successful
    replacement request and is the cooldown marker, not a delivery receipt.
  - Orders exposes `requestOrderLinkResend(executor, { orderNumber, email })`.
    One guarded `UPDATE orders SET link_sent_at = now()` matches only:
    `order_number = $1`, `lower(email) = lower($2)`, status in
    `paid`/`shipped`/`delivered`, `access_token IS NOT NULL`, and
    `link_sent_at IS NULL OR link_sent_at < now() - interval '10 minutes'`,
    returning `{ orderNumber, email, accessToken }`. The database clock
    evaluates the cooldown, and the single statement makes concurrent requests
    race safely. Orders imports nothing from Notifications.
  - Notifications gains a pure `order-link` template and
    `sendOrderLinkEmail`, reusing the confirmation email's Resend client,
    sender resolution, and logging rules. Only a fixed label and the provider
    error type are logged.
  - `POST /api/orders/resend-link` is a thin orchestrator: it validates the
    input, calls Orders, builds the tokenized URL from `siteConfig.url` only
    when a match is returned, and calls Notifications. It always returns
    `200 { "message": "If an order matches, we've emailed the link" }` with
    `Cache-Control: no-store`; a non-match, malformed JSON, and invalid fields
    deliberately look identical to a match.
  - `/orders/lookup` renders a client form for the order number and email.
    After any completed request it shows the same generic message, including
    after a network failure. The page is noindex/no-referrer and inherits the
    DEC-053 headers.
  - Checkout shows guests a `Confirm email` field and the inline note
    `Have an account? Sign in` linking to `/sign-in?callbackUrl=%2Fcheckout`.
    A blank or mismatched confirmation blocks submit with a clear message;
    matching is trimmed and case-insensitive because checkout normalises the
    address. Signed-in users see neither control.
  - The success page shows a guest-only recovery panel: it states that the
    order link was sent to the checkout address, suggests bookmarking, links
    to `/orders/lookup`, and offers `Create an account with this email` to
    `/sign-up?callbackUrl=%2Forders`. The access token is never rendered.
- **Rejected alternatives:**
  - Distinguishing "sent", "not found", and "too soon" in the response — turns
    the endpoint into an enumeration oracle.
  - Treating a 400 validation response as safe to return — its shape still
    differs from a non-match.
  - Emailing without a per-order cooldown — lets one order be spammed and
    makes provider failures more likely.
  - Letting Orders call Notifications directly — violates the module
    dependency direction; the route handler is the orchestrator.
  - Returning the whole order view from Orders — Notifications needs only the
    order number, recipient, and link; extra data is unnecessary PII surface.
  - Applying this to customer orders — they already have account history and
    normally store no access token.
  - IP-level rate limiting in V1 — no shared limiter existed then (DEC-013),
    so the per-order cooldown was the concrete requirement; DEC-056 later
    added distributed IP-level limits to this endpoint.
  - Server-side confirmation of the checkout confirm-email — it is a typo
    guard in the browser, not an authorization control.
- **Implications:** `link_sent_at` is stamped before the provider send, so a
  failed send still consumes the cooldown. The uniform response cannot make
  timing identical: a matched request waits for the provider send and a
  non-match does not. No body, status, or error shape distinguishes them. The
  success panel asserts an email was sent; it cannot verify delivery. A guest
  who keeps neither the link nor access to the email address still has no
  recovery path.
- **Status:** accepted

---

## DEC-055: Production hardening: server-only APP_URL, display timezone, startup configuration check

- **Date:** 2026-11-19
- **Context:** Production runs on Vercel, whose runtime clock is UTC and whose
  default host is the project's `*.vercel.app` domain. Absolute URLs, displayed
  dates, and configuration failures must not depend on those defaults.
- **Chosen:**
  - `siteConfig.url` resolves `APP_URL` first, then `NEXT_PUBLIC_APP_URL`,
    then `http://localhost:3000`, and strips trailing slashes. `APP_URL` is
    server-only; `siteConfig.url` must only be used in server code.
    `NEXT_PUBLIC_APP_URL` remains as a fallback for older local setups.
  - `siteConfig.timeZone` is `Asia/Dhaka`, and every display
    `Intl.DateTimeFormat` sets it explicitly. Analytics bucketing (DEC-048) is
    unchanged.
  - `findEnvProblems` checks required variables and shape (https URLs with a
    shared origin, secret length, Stripe prefixes) without ever including a
    value. `src/instrumentation.ts` runs it only in a Vercel production
    runtime, outside the build phase, and throws on failure.
  - `next.config.ts` adds a temporary redirect from `REDIRECT_FROM_HOST` to
    `APP_URL` when both are set. API routes (including the Stripe webhook),
    `/_next` assets, and `/.well-known` are excluded so a redirected POST
    cannot break webhook delivery.
  - The database client sets a 15-second connection timeout and logs only a
    pool error's name.
- **Rejected alternatives:**
  - Requiring `NEXT_PUBLIC_APP_URL` for absolute URLs — it exposes the origin
    to the browser and cannot safely hold environment-specific hosts.
  - Formatting dates in the runtime's local timezone — Vercel is UTC.
  - Blocking local production builds on the configuration check — only Vercel
    production traffic must fail fast.
  - Logging the pool error message or connection string — it can contain
    credentials.
- **Implications:** Deployments must set `APP_URL` to an https URL on the same
  origin as `BETTER_AUTH_URL`. Existing `NEXT_PUBLIC_APP_URL`-only local setups
  keep working. Any new displayed date must set `timeZone` explicitly.
- **Status:** accepted

---

## DEC-056: Distributed sliding-window rate limiting with Upstash Redis and graceful fallback

- **Date:** 2026-11-30
- **Context:** DEC-013 excluded Redis from the Core Release until justified by a
  concrete bottleneck or security requirement. Because guest checkout reserves
  `inventory.quantity` immediately in the order-creation transaction before
  Stripe payment (DEC-032), an unthrottled public `POST /api/checkout` endpoint
  allows a script to lock 100% of store stock for ~31 minutes per loop
  (Inventory-Hoarding DoS), flood `carts`/`orders`, and exhaust Stripe/Resend
  quotas.
- **Chosen:**
  - Introduce `@upstash/ratelimit` and `@upstash/redis` isolated inside a single
    module (`src/lib/rate-limit/index.ts`), superseding DEC-013 specifically for
    rate limiting (no Redis caching or session storage).
  - Enforce per-IP sliding-window limits across four mutation surfaces:
    `checkout` (5 req / 60s), `cartWrite` (30 req / 60s), `orderLookup`
    (5 req / 15m, evaluated before body/DB reads to preserve DEC-054's
    anti-enumeration guarantee), and `authWrite` (10 req / 60s on POST auth
    mutations).
  - Degrade cleanly across environments: `NODE_ENV === "test"` bypasses by
    default (overridable with `RATE_LIMIT_FORCE_ENABLE=1`) so concurrency
    integration tests never trip synthetic 429s; local development without
    both Upstash credentials falls back to a bounded (5,000-key), per-process
    in-memory sliding-window store; transient Upstash network errors log a
    redacted error name and fail open so a Redis blip never blocks checkout.
- **Rejected alternatives:**
  - PostgreSQL-backed rate-limit counters — shifts DoS write amplification onto
    the primary OLTP database pool.
  - Hard-failing checkout on Redis network errors — sacrifices revenue
    availability during transient third-party blips.
- **Implications:** `TooManyRequestsError` (`429 RATE_LIMITED` + `Retry-After`)
  joins the standard error envelope in `handle()`. Deployments configure
  `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` as a pair; if either
  is missing, the application uses the per-process fallback, whose counters are
  not shared across instances. The Upstash limiter also keeps a per-instance
  `ephemeralCache` so repeat flooders are blocked without spending Redis
  commands.
- **Status:** accepted

---

## DEC-057: 90-day TTL on guest order bearer access tokens

- **Date:** 2026-11-30
- **Context:** DEC-034 and DEC-052 store raw 256-bit `orders.access_token`
  values so confirmation and recovery emails share one revocable link without
  invalidating bookmarks upon account claiming. Leaving bearer URL tokens valid
  forever, however, creates indefinite exposure if an old link is forwarded or
  retained in browser history.
- **Chosen:** Enforce a 90-day read and resend window
  (`orders.created_at >= now() - interval '90 days'`, evaluated on the database
  clock) when authorizing via `?token=` in `getOrderForViewer` and
  `requestOrderLinkResend`. Signed-in verified account owners (`orders.user_id`,
  DEC-052) retain permanent access to their order history.
- **Rejected alternatives:**
  - Clearing `access_token` upon account claim — breaks emailed/bookmarked links
    immediately (already rejected in DEC-052).
  - Application-layer token encryption at rest — introduces key-rotation
    operational overhead disproportional to a read-only receipt capability at
    SMB scale.
- **Implications:** Zero schema migration required. Guests viewing an order
  older than 90 days can still claim permanent access at any time by verifying
  an account with the checkout email (DEC-052).
- **Status:** accepted

---

## DEC-058: Dual-transport PostgreSQL driver (Neon WebSocket + node-postgres TCP)

- **Date:** 2026-11-30
- **Context:** DEC-026 adopted `@neondatabase/serverless` `Pool` for
  transactional support on Neon. However, `@neondatabase/serverless` speaks
  Neon's WebSocket proxy protocol (`wss://<host>/v2`), not raw PostgreSQL TCP
  wire protocol — preventing GitHub Actions `services: postgres` (`postgres:17`
  on `localhost:5432`) and local Docker PostgreSQL instances from running the
  integration suite without external cloud dependencies.
- **Chosen:** `src/lib/db/driver.ts` inspects the connection URL hostname:
  `*.neon.tech` endpoints use `@neondatabase/serverless` `Pool`
  (`drizzle-orm/neon-serverless`), while standard PostgreSQL hosts use `pg.Pool`
  (`drizzle-orm/node-postgres`). `src/test/global-setup.ts` selects the matching
  Drizzle migrator.
- **Rejected alternatives:**
  - Connecting GitHub Actions to a live cloud Neon branch — requires repository
    secrets on forks/PRs, adds cross-region WebSocket latency, and risks
    parallel CI runs colliding on shared state.
  - Running a sidecar Neon WebSocket proxy container in CI — extra moving parts
    compared to standard `pg.Pool`.
- **Implications:** Production and Neon development environments continue using
  Neon's pooled WebSocket driver unchanged, while GitHub Actions CI and
  contributors cloning the public repository can run all unit and concurrency
  integration tests against an ephemeral `postgres:17` container at $0 cost.
  The CI image major version must match the managed database: PostgreSQL 17+
  reports `ON DELETE RESTRICT` violations as `23001`, while 16 reports `23503`.
- **Status:** accepted
