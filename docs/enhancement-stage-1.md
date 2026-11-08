# Enhancement Backlog — Stage 1

Summary of Enhancement Backlog Stage 1, delivered after Phases A–D. Delivery statuses are
recorded in docs/roadmap.md and docs/scope.md; accepted decisions in docs/decisions.md.

## What was built

### Storefront product sorting — DEC-043

User-selectable storefront product sorting (`newest`, `price-asc`, `price-desc`, `relevance`)
via no-JS GET forms, added to the existing product listing and category browsing routes.
Defaults are unchanged (`newest` without `q`, `relevance` with `q`), every sort order appends
`created_at DESC, id DESC` for deterministic pagination, and sorted URLs keep the existing SEO
canonical/noindex treatment.

### Collections — DEC-044, DEC-045, DEC-046

Curated, manually ordered product groups owned entirely by Catalog (see
docs/architecture/modules.md). Migration 0003 adds the `collections` and `collection_products`
tables with cascading foreign keys and indexes. DEC-044 enforces the 200-product
batch cap and atomic membership replacement in the service layer.
Stage 2B delivered admin curation pages and API plus storefront `/collections` and
`/collections/[slug]` pages (default `featured` sort), with SEO, sitemap, and navigation
integration.

### Homepage content management — DEC-047

Admin-editable singleton homepage content (hero heading/subheading/CTA plus up to 4 featured
collections) owned by the new Content module. Migration 0004 adds `homepage_content` and
`homepage_featured_collections`. Falls back to `siteConfig` defaults when no row is saved, so
the storefront home page renders unchanged out of the box.

### Basic admin analytics — DEC-048

Totals-only admin dashboard metrics (orders, revenue, customers, catalog, low stock, recent
orders, rolling sales windows) served as read-only aggregate queries. Admin owns no tables and
nothing is persisted or cached (docs/architecture/modules.md, resolved DEC-048).

### Not built: option filters

Option filters (Step 1b) are not part of Stage 1 deliverables. No code, schema, migration, or
route was added for them.

## New routes

Storefront pages:
- `/collections` — src/app/(storefront)/collections/page.tsx (new)
- `/collections/[slug]` — src/app/(storefront)/collections/[slug]/page.tsx (new)
Sorting (DEC-043) was added to the existing listing routes —
src/app/(storefront)/products/page.tsx and src/app/(storefront)/categories/[slug]/page.tsx
— so no new route was added for it.

Admin pages:
- `/admin/collections` — src/app/(admin)/admin/collections/page.tsx (new)
- `/admin/collections/new` — src/app/(admin)/admin/collections/new/page.tsx (new)
- `/admin/collections/[id]` — src/app/(admin)/admin/collections/[id]/page.tsx (new)
- `/admin/homepage` — src/app/(admin)/admin/homepage/page.tsx (new)
- `/admin` dashboard now renders analytics metrics — src/app/(admin)/admin/page.tsx (modified)

API routes:
- `GET, POST /api/admin/collections` — src/app/api/admin/collections/route.ts (new)
- `GET, PATCH, DELETE /api/admin/collections/[id]` — src/app/api/admin/collections/[id]/route.ts (new)
- `PUT /api/admin/collections/[id]/products` — src/app/api/admin/collections/[id]/products/route.ts (new)
- `GET, PUT /api/admin/homepage` — src/app/api/admin/homepage/route.ts (new)

## New migrations

- `drizzle/0003_spooky_tarot.sql` — creates `collections` and `collection_products`, with indexes and cascading foreign keys to `collections` and `products`.
- `drizzle/0004_odd_absorbing_man.sql` — creates `homepage_content` (singleton, CHECK-enforced) and `homepage_featured_collections` (foreign key to `collections`, `sort_order` index).

## Deployment note

Migrations are applied manually with `pnpm db:migrate` and must be applied to a database
**before** deploying code that queries the new tables. Running `next build` against a
database without the `collections` table fails while prerendering `/checkout/cancel`,
because the site header queries `collections`.

## Known findings

- `orders.paid_at` is nullable and no CHECK constraint ties it to money-collected statuses
  (docs/decisions.md, DEC-048).
- No `(status, paid_at)` index exists on `orders`; the analytics orders aggregate scans the
  table (docs/decisions.md, DEC-048).
