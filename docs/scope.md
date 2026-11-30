# Product Scope

This document defines the intended scope of Commerce-Core.

Its purpose is to prevent unnecessary feature creep and maintain a clear distinction between the Core Release, near-term enhancements, longer-term future work, and features intentionally outside the project's goals.

Nothing described here as postponed is abandoned. Sequencing protects finishing a real, deployable product — the biggest risk on a solo, part-time timeline is not a missing feature, it's an unfinished one.

---

# Version 1 — Core Release

Must be built, deployed, and functioning end-to-end before any Enhancement Backlog work begins (see Scope Management Rules). This is the release that gets demoed, documented, and put on a resume.

## Phase A — Foundation

* Authentication (registration, login, guest checkout, password reset)
* Role-based authorization (Customer, Admin)
* Database schema and migrations (PostgreSQL / Drizzle ORM — DEC-007)
* Product catalog — attribute-based, so it can support more than one product vertical without a schema rewrite
* Categories
* Product variants
* Variant-level inventory tracking
* Product images (Cloudinary — DEC-009)

## Phase B — Storefront

* Home page
* Product listing
* Product detail page
* Category browsing
* Basic product search (PostgreSQL Full-Text Search — DEC-011)
* Basic filtering (category, price, availability)
* SEO: metadata generation, sitemap.xml, robots.txt, canonical URLs, basic JSON-LD for products

## Phase C — Commerce

**Status:** implemented — cart, checkout, payment, order creation, confirmation email, and order history.

* Shopping cart (guest + persistent for logged-in customers)
* Checkout (with configurable flat-rate shipping — DEC-012)
* Stripe integration — isolated in `paymentService.ts` (DEC-002). All Stripe SDK calls live there and nowhere else. This is separation of concerns, not a multi-provider abstraction — no provider interface, no pluggability layer, until a second provider is an actual requirement.
* Order creation and confirmation
* Order confirmation email via Resend (DEC-010)
* Customer-facing order history

## Phase D — Admin

**Status:** complete — dashboard overview (basic), product CRUD, category
management (collections deferred to Enhancement Backlog — see DEC-040),
inventory management, order management, customer list.

**At the end of Phase D, Commerce-Core is a real, deployable, demoable store.** This is the checkpoint to polish, document, and present — not a placeholder on the way to somewhere else.

---

# Version 1 — Enhancement Backlog

Postponed intentionally. Do not start until Phases A–D are deployed and working end-to-end.

### Stage 1

* Storefront product sorting — done (DEC-043)
* Collections (curated cross-category product groupings) — done (DEC-044, DEC-045, DEC-046)
* Homepage content management — done (DEC-047)
* Basic analytics (totals: orders, revenue, products, customers — no charts, no dashboards) — done (DEC-048)
* Option filters — pending (not started; Step 1b)

### Stage 2 (deferred)

* Coupons and discounts (percentage, fixed amount, expiry, usage limits) — deferred: complexity.
* Wishlist — deferred: low priority.
* Media management UI (vs. direct Cloudinary usage) — deferred: not critical for now.
* Redis-based caching — deferred: extra infrastructure/dependency (DEC-013). Rate limiting is implemented separately with Upstash Redis (DEC-056).

---

# Version 2 (Future Enhancements)

Consider only after the Core Release and Enhancement Backlog are stable and production-quality.

* Product reviews
* Store credits
* Gift cards
* Email marketing
* Loyalty program
* Product recommendations
* Recently viewed products
* Saved carts
* Internationalization
* Multi-currency support
* Multi-provider payment support (only if a concrete second-provider requirement emerges — e.g. a client needing a payment rail Stripe doesn't serve)
* Multi-jurisdiction tax handling
* Advanced analytics
* Search engine replacement (Meilisearch / Typesense)

---

# Out of Scope

The following are intentionally excluded from Commerce-Core:

* Marketplace functionality
* Multi-vendor architecture
* Multi-tenant SaaS
* ERP systems
* CRM systems
* Warehouse Management Systems (WMS)
* Point-of-Sale systems
* Accounting software
* AI-generated product content
* Virtual try-on
* Blockchain or Web3 integrations
* Microservices
* Event sourcing
* CQRS
* Kubernetes-focused infrastructure

These may be valuable in other contexts but are outside the objectives of Commerce-Core.

---

# Scope Management Rules

Before adding any new feature, ask:

1. Does this solve a real business problem for our target users?
2. Is this required for a production-ready release **at this project's actual size, and this developer's actual timeline** — not production-ready in the abstract?
3. Can this be implemented without significantly increasing architectural complexity, or is that complexity driven by a concrete current requirement rather than a hypothetical future one?
4. Will this improve the project as a reusable commerce foundation?

If the answer to any of these is "No," the feature is postponed or rejected.

**Phase gating:** Do not begin Enhancement Backlog or Version 2 work until the current phase — or the full Core Release, if earlier — is complete, deployed, and functioning end-to-end. This mirrors the incremental-development rule in `CLAUDE.md`: small, reviewable, sequential changes, not large parallel builds.

Maintaining a focused and finished product is more valuable than maximizing feature count.