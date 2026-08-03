# Entity-Relationship Design — Catalog & Inventory (Phase A)

Scope: Users, Categories, Products, Variants, Options, Images, Inventory —
the Phase A foundation only. Cart, Checkout, Orders, Customers, and
Addresses get their own ERD when Phase C begins; nothing here should be
read as final for those.

This document is the reviewed source of truth for `src/lib/db/schema.ts`.
If code and this document disagree, this document wins until deliberately
updated — not the other way around.

---

## Conventions

- Relational schema via Drizzle ORM against PostgreSQL only — see DEC-007.
- All primary keys: UUID.
- All money: integer minor units (`1999` = $19.99), single currency for V1,
  configured at the application level rather than stored per-row — see
  DEC-020.
- `created_at` on every table, including pure join tables (useful audit
  trail — "when was this association made"). `updated_at` only on tables
  with columns that can genuinely be edited after creation — not on pure
  join tables, since a join row has nothing to update; you delete and
  reinsert instead.
- Naming: `snake_case`, table names plural.
- Deletion behavior for every foreign key is specified explicitly — see
  DEC-018. None are left to defaults.
- Both catalog-completeness invariants (≥1 category, ≥1 variant per
  product) are enforced at the draft→published transition, not at creation
  time — see DEC-019. A draft product may legitimately have zero of either
  mid-edit.

---

## Tables

### `users`
| Column | Type | Notes |
|---|---|---|
| id | uuid, pk | |
| email | text | **unique**, not null |
| password_hash | text | not null |
| role | enum(`customer`, `admin`) | not null, default `customer` |
| created_at | timestamp | |
| updated_at | timestamp | |

---

### `categories`
| Column | Type | Notes |
|---|---|---|
| id | uuid, pk | |
| name | text | not null |
| slug | text | unique, not null |
| parent_id | uuid, FK → `categories.id` | nullable, `ON DELETE SET NULL` |
| created_at | timestamp | |
| updated_at | timestamp | |

**App-level rule:** prevent cycles in `parent_id` — not enforceable by the schema itself.

**Index:** `parent_id` — category trees are traversed by parent lookups on every storefront navigation render.

---

### `products`
| Column | Type | Notes |
|---|---|---|
| id | uuid, pk | |
| name | text | not null |
| slug | text | unique, not null |
| description | text | nullable |
| status | enum(`draft`, `published`) | not null, default `draft` |
| is_disabled | boolean | not null, default `false` |
| deleted_at | timestamp | nullable — soft delete / archive |
| created_at | timestamp | |
| updated_at | timestamp | |

**No price, SKU, or stock column here — ever.** See DEC-016.

**Purchasable check** (per DEC-015; use everywhere — storefront queries, admin lists, sitemap generation):
```
status = 'published' AND is_disabled = false AND deleted_at IS NULL
```

**Index:** partial index backing the purchasable check directly —
```ts
index("products_purchasable_idx")
  .on(table.status, table.is_disabled)
  .where(sql`${table.deleted_at} IS NULL`)
```
Without this, every catalog listing query sequential-scans once real data
volume exists. Cheap now, painful to add later under load.

**Invariant enforcement:** "≥1 category" and "≥1 variant" are validated
when a product moves from `draft` to `published`, not at product creation
— see DEC-019.

---

### `product_categories` (join)
| Column | Type | Notes |
|---|---|---|
| product_id | uuid, FK → `products.id` | `ON DELETE CASCADE` |
| category_id | uuid, FK → `categories.id` | `ON DELETE RESTRICT` |
| created_at | timestamp | |

Primary key: (`product_id`, `category_id`)

**App-level rule:** every *published* product must have ≥1 row here (PRD
Business Rule; enforced at publish time per DEC-019) — the join table
alone can't enforce a minimum. `category_id` uses `RESTRICT` specifically
so a category delete can't silently drop a published product below that
minimum; Catalog must reassign or block the deletion (DEC-018).

**Index:** `category_id` — supports "list products in category X" queries.

---

### `product_images`
| Column | Type | Notes |
|---|---|---|
| id | uuid, pk | |
| product_id | uuid, FK → `products.id` | `ON DELETE CASCADE` |
| cloudinary_public_id | text | not null |
| url | text | not null |
| alt_text | text | nullable |
| sort_order | integer | not null, default `0` |
| created_at | timestamp | |

Provider: Cloudinary — see DEC-009. Only the reference (public ID, URL) is
stored here; no image files in PostgreSQL.

**Index:** `product_id` — every storefront product page fetches its image gallery by product.

---

### `product_options`
| Column | Type | Notes |
|---|---|---|
| id | uuid, pk | |
| product_id | uuid, FK → `products.id` | `ON DELETE CASCADE` |
| name | text | not null — e.g. "Size", "Color" |
| created_at | timestamp | |
| updated_at | timestamp | |

Unique: (`product_id`, `name`) — no duplicate option names within a product.

**Index:** `product_id` — an option set is fetched on every product page and admin edit form.

---

### `product_option_values`
| Column | Type | Notes |
|---|---|---|
| id | uuid, pk | |
| option_id | uuid, FK → `product_options.id` | `ON DELETE CASCADE` |
| value | text | not null — e.g. "S", "Blue" |
| created_at | timestamp | |
| updated_at | timestamp | |

Unique: (`option_id`, `value`) — no duplicate values within an option.

**Index:** `option_id` — an option's values are fetched whenever the option is loaded.

---

### `variants`
| Column | Type | Notes |
|---|---|---|
| id | uuid, pk | |
| product_id | uuid, FK → `products.id` | `ON DELETE RESTRICT` — see DEC-018 |
| sku | text | unique, not null |
| price | integer | not null, minor units, single currency — see DEC-020 |
| image_id | uuid, FK → `product_images.id` | nullable, `ON DELETE SET NULL` |
| created_at | timestamp | |
| updated_at | timestamp | |

**App-level rules:**
- Every *published* product has ≥1 variant, always — option-less products
  get a silently auto-created default variant (DEC-016), and the
  ≥1-variant invariant is validated at publish time (DEC-019), not
  creation time.
- `image_id`, if set, should belong to the same `product_id` — not
  enforced by this FK alone (known gap, see DEC-017).

**Index:** `product_id` — every storefront product page fetches its variants by product.

---

### `variant_option_values` (join)
| Column | Type | Notes |
|---|---|---|
| variant_id | uuid, FK → `variants.id` | `ON DELETE CASCADE` |
| option_value_id | uuid, FK → `product_option_values.id` | `ON DELETE RESTRICT` |
| created_at | timestamp | |

Primary key: (`variant_id`, `option_value_id`)

**App-level rule:** the *set* of `option_value_id`s per variant must be
unique within a product — no two variants of the same product share an
identical combination. Not expressible as a schema constraint on this join
table; enforced in Catalog's create/update logic. `option_value_id` uses
`RESTRICT` (DEC-018) so a value still referenced by a variant can't be
deleted out from under it.

**Index:** `option_value_id` — supports reverse lookups ("which variants use this value").

---

### `inventory`
| Column | Type | Notes |
|---|---|---|
| id | uuid, pk | |
| variant_id | uuid, FK → `variants.id` | **unique**, `ON DELETE CASCADE` |
| quantity | integer | not null, default `0`, **CHECK `quantity >= 0`** |
| low_stock_threshold | integer | not null, default `0` |
| created_at | timestamp | |
| updated_at | timestamp | |

Deliberately a separate table from `variants` — see DEC-014. One-to-one
enforced via the unique constraint on `variant_id`. The `CHECK` constraint
is a defense-in-depth backstop against a stock-decrement bug driving
quantity negative — the application should never rely on the database to
catch this, but it's a cheap guarantee to have anyway.

---

## Validated against representative examples

- **T-shirt** — Size (S/M/L) × Color (Black/White): 1 product, 2 options,
  5 option values, up to 6 variants, each variant with 2 rows in
  `variant_option_values`.
- **Coffee** — Roast (Light/Dark) × Grind (Whole bean/Ground): same shape,
  2 options, 4 values, up to 4 variants. Confirms the schema doesn't
  hardcode a fashion-specific concept anywhere (DEC-003).
- **Plain product, no options** — 1 auto-created default variant
  (DEC-016); zero rows in `product_options`, `product_option_values`, and
  `variant_option_values` for that product.
- **Product in two categories** — 2 rows in `product_categories`.
- **Draft product** — `status = 'draft'`; fails the purchasable check
  (DEC-015) regardless of `is_disabled`/`deleted_at` values. May legally
  have zero categories/variants while in this state (DEC-019).
- **Product with several ordered images** — N rows in `product_images`
  with `sort_order` 0..N-1; each variant's `image_id` points to one of
  them, or is `null` (application falls back to `sort_order = 0`).

---

## Open items carried forward — not blocking Phase A

- **Variant-level active/disabled flag** (e.g. discontinue just the XL
  size without touching the rest of the product) — not in this schema.
  Deferred under YAGNI; no concrete requirement yet. Additive if it's ever
  needed — a boolean column, not a restructuring.
- **`variants.image_id` same-product enforcement** — currently
  application-level only, not a composite FK. Revisit if this ever
  produces a real bug rather than a theoretical one.