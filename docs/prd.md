# Product Requirements Document (PRD)

## Commerce-Core Version 1

---

# 1. Problem Statement

Small and medium-sized businesses often face a trade-off between hosted e-commerce platforms that limit customization and custom-built solutions that require significant development effort.

Commerce-Core aims to provide a production-oriented e-commerce foundation that enables developers to build modern online stores more efficiently while maintaining flexibility, maintainability, and engineering quality — reusable across client verticals rather than tied to one product category.

Version 1 focuses on delivering the core capabilities required to operate a real online store without attempting to solve enterprise-scale problems.

---

# 2. Business Goals

Version 1 should enable the following outcomes:

* Allow store administrators to manage products, inventory, collections *(Enhancement Backlog — see scope.md)*, orders, and promotions without developer assistance.
* Provide customers with a fast, intuitive, and SEO-friendly shopping experience.
* Support the complete purchase lifecycle from product discovery to successful checkout.
* Establish a modular, attribute-based product model that can be adapted across different client verticals without a schema rewrite.
* Prioritize maintainability and simplicity over excessive feature count.

---

# 3. User Roles

## Guest

Can:

* Browse products
* Search products
* Filter products
* View collections *(Enhancement Backlog — see scope.md)*
* Add products to cart
* Checkout without creating an account

---

## Customer

Inherits all Guest capabilities and can additionally:

* Manage profile information
* View order history
* Track orders
* Save wishlist *(Enhancement Backlog — see scope.md)*
* Save shopping cart across devices
* Manage saved addresses

---

## Administrator

Responsible for operating the store.

Can:

* Manage products
* Manage product variants
* Manage categories
* Manage collections *(Enhancement Backlog — see scope.md)*
* Manage inventory
* Manage customers
* Manage orders
* Manage coupons and discounts *(Enhancement Backlog — see scope.md)*
* Configure homepage content *(Enhancement Backlog — see scope.md)*
* View basic sales statistics *(Enhancement Backlog — see scope.md)*

---

# 4. Functional Requirements

Grouped by build phase. Phase definitions and sequencing rules live in `scope.md` — this section defines *what* each requirement means; `scope.md` defines *when* it gets built and enforces that order.

## Phase A — Foundation

**Authentication**
* Customer registration
* Customer login
* Guest checkout
* Password reset
* Secure authentication
* Role-based authorization

**Product Catalog**
* Attribute-based product model (supports multiple product verticals, not fashion-specific)
* Variant management
* Product images
* Categories
* Collections *(Enhancement Backlog — see scope.md)*
* Product status (Draft / Published)
* Product visibility

**Inventory**
* Variant-level inventory
* Stock updates
* Low-stock indication
* Out-of-stock handling
* Inventory validated at checkout, not at add-to-cart

## Phase B — Storefront

**Search & Discovery**
* Product search (keyword)
* Category browsing
* Collection browsing *(Enhancement Backlog — see scope.md)*
* Basic filtering: category, price, availability
* Basic sorting

**SEO**
* Metadata generation
* XML sitemap
* Robots configuration
* Canonical URLs
* Basic structured data (JSON-LD) for products

## Phase C — Commerce

**Shopping Cart**
* Add/remove products
* Quantity updates
* Guest cart
* Customer persistent cart
* Price calculation

**Checkout**
* Guest checkout
* Customer checkout
* Shipping address
* Billing information
* Shipping method (single method for V1; see Open Questions)
* Stripe integration, isolated in a dedicated service module (`paymentService.ts`) — no multi-provider abstraction (see Constraints)
* Order confirmation (email)

**Orders**
* Order creation
* Order status updates
* Customer order history
* Order tracking
* Admin order management

## Phase D — Admin

**Admin Dashboard**
* Dashboard overview (basic)
* Product management
* Order management
* Inventory management
* Customer management
* Collection management *(Enhancement Backlog — see scope.md)*

---

## Enhancement Backlog *(post-Core, see scope.md)*

* Coupon and discount system (percentage, fixed, expiry, usage limits, activation/deactivation)
* Wishlist
* Basic sales analytics (totals only: orders, revenue, products, customers)
* Homepage content configuration
* Advanced filtering (size, color, or other vertical-specific facets, once a real vertical is being built for)
* Media management UI

---

# 5. Non-Functional Requirements

## Performance

* Fast page loads
* Efficient database queries
* Optimized images
* Server-side rendering where appropriate

## SEO

* Covered under Phase B functional requirements above (SEO is Core, not deferred — it's a primary reason Next.js/SSR was chosen).

## Security

* Secure authentication
* Authorization
* Input validation
* Rate limiting
* Protection against common web vulnerabilities
* Secure password storage

## Reliability

* Meaningful error handling
* Logging
* Configuration management
* Database migrations
* Backup-friendly architecture

## Accessibility

* Semantic HTML
* Keyboard navigation
* Accessible forms
* Appropriate contrast and labels

## Developer Experience

* Clear project structure
* Consistent coding standards
* API documentation
* Automated testing (meaningful coverage of critical paths — checkout, inventory, auth — not exhaustive coverage)
* CI-ready repository

---

# 6. Business Rules

* Every product must belong to at least one category.
* Products may contain one or more variants.
* Inventory is tracked per variant.
* Draft products are not publicly visible.
* Disabled products cannot be purchased.
* Coupons cannot be applied after an order is completed. *(applies once coupons are built — see Enhancement Backlog)*
* Coupons cannot reduce the order total below zero. *(same)*
* Completed orders become immutable.
* Inventory is validated during checkout.
* Customers may checkout without creating an account.

---

# 7. MVP Scope

The scope and build sequencing of Version 1 is defined in `scope.md`. That document is authoritative — this PRD's Functional Requirements describe what each feature means, not when it is built.

Enhancement Backlog and Version 2 features must not be implemented ahead of the phase sequencing defined in `scope.md`, even if `AGENTS.md`/`CLAUDE.md`'s allowance for AI-assisted speed makes parallel generation technically possible. Sequential, verifiable build order takes priority over generation speed (see `CLAUDE.md`, Incremental Development).

---

# 8. Assumptions & Constraints

## Assumptions

* Target businesses are small to medium-sized retailers across multiple product verticals — not limited to a single category.
* Product catalogs are expected to remain within the typical scale of SMB stores.
* A single administrator manages the store.
* Customers primarily browse on mobile and desktop web.
* Target market is global/generic for V1 — no region-specific payment rails (e.g. bKash, SSLCommerz) are assumed to be a requirement.

## Constraints

* Single-developer project.
* Zero-budget development using free-tier tools where possible.
* English language for Version 1.
* Single payment provider (Stripe) for V1, isolated in a dedicated service module. No multi-provider abstraction until a second provider is a concrete requirement.
* No multi-jurisdiction tax handling in V1 — deferred to Version 2 if it becomes a real requirement.
* Monolithic architecture.
* PostgreSQL as the primary database.

---

# 9. Success Criteria

Commerce-Core Version 1 is considered successful when:

* The Core Release (Phases A–D in `scope.md`) is deployed and a real store could realistically operate on it after payment configuration.
* Administrators can independently manage products, inventory, collections *(Enhancement Backlog — see scope.md)*, and orders.
* Customers can successfully browse, search, purchase, and track orders.
* Core business workflows are documented and tested.
* The attribute-based product model supports a second product vertical without a schema rewrite — a concrete, checkable test of the "reusable foundation" goal, not just an aspiration.

---

# 10. Risks

* Scope creep leading to delayed completion — mitigated by phase gating in `scope.md`.
* Underestimating the complexity of commerce workflows (inventory concurrency, webhook idempotency).
* Third-party payment integration challenges (Stripe webhook reliability, testing).
* Free-tier infrastructure limitations.
* Insufficient testing of edge cases.
* Attempting parallel, large-scope AI-assisted generation instead of sequential, verified builds — increases the risk of shipping code the developer cannot fully explain or debug.

---

# 11. Open Questions

* How should homepage content be managed — hardcoded for Core, CMS-lite in Enhancement Backlog? *(Deferred — see scope.md Enhancement Backlog.)*
* Should a dedicated search engine be introduced later? *(Deferred to Version 2 — PostgreSQL Full-Text Search covers V1, see DEC-011.)*

**Resolved (see decisions.md):**

| Question | Decision |
|---|---|
| What shipping model for V1? | Configurable flat rate, inline in Checkout (DEC-012) |
| Which email provider? | Resend (DEC-010) |
| Search strategy for V1? | PostgreSQL Full-Text Search (DEC-011) |

---

**Status:** Draft v2 — revised after scope/timeline discussion (Core Release / Enhancement Backlog split, global market decision, Stripe isolation vs. abstraction, SEO retained in Core).

This document is expected to evolve throughout the project as new requirements are discovered and validated.