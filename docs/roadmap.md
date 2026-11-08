# Commerce-Core Roadmap

## Phase A — Foundation
- Authentication (registration, login, guest checkout, password reset)
- Role-based authorization (Customer, Admin)
- Database schema and migrations (PostgreSQL / Drizzle ORM)
- Product catalog — attribute-based (DEC-003)
- Categories
- Product variants
- Variant-level inventory tracking
- Product images (Cloudinary — DEC-009)

## Phase B — Storefront

**Status:** complete — all items below are implemented, tested, and verified
(URL structure and read-path decisions: DEC-029/DEC-030).
- Home page
- Product listing
- Product detail page
- Category browsing
- Basic product search (PostgreSQL Full-Text Search — DEC-011)
- Basic filtering (category, price, availability)
- SEO: metadata generation, sitemap.xml, robots.txt, canonical URLs, basic JSON-LD for products (DEC-004)

## Phase C — Commerce

**Status:** implemented — cart, checkout, payment, order creation, confirmation email, and order history.
- Shopping cart (guest + persistent for logged-in customers)
- Checkout (includes configurable flat-rate shipping — DEC-012)
- Stripe integration — isolated in `paymentService.ts` (DEC-002)
- Order creation and confirmation
- Order confirmation email via Resend (DEC-010)
- Customer-facing order history

## Phase D — Admin
- Dashboard overview (basic)
- Product CRUD
- Category management (collections deferred to Enhancement Backlog)
- Inventory management
- Order management
- Customer list

## Enhancement Backlog (post-Core Release)
- Collections (complete — Step 2A backend: DEC-044, DEC-045; Step 2B admin UI and storefront pages: DEC-046)
- Coupons and discounts
- Wishlist
- Basic analytics (complete — Step 4 totals-only admin dashboard metrics: DEC-048)
- Homepage content management (complete — DEC-047)
- Advanced filtering/sorting (Step 1a: storefront product sorting complete — DEC-043)
- Media management UI
- Redis-based caching and rate limiting (post-Core engineering enhancement — DEC-013)

## Version 2 (Future)
- Product reviews
- Store credits, gift cards
- Email marketing, loyalty program
- Product recommendations, recently viewed
- Internationalization, multi-currency
- Multi-provider payment support (if concrete requirement emerges)
- Multi-jurisdiction tax handling
- Dedicated search engine (Meilisearch / Elasticsearch)