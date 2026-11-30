/**
 * Commerce-Core relational schema (Drizzle ORM, PostgreSQL).
 *
 * Source of truth: `docs/architecture/erd.md` (reviewed). If this file and the
 * ERD ever disagree, the ERD wins until deliberately updated — per its own
 * header. Decisions referenced here live in `docs/decisions.md`.
 *
 * Conventions (from the ERD):
 * - UUID primary keys (exception: `better-auth` tables, see DEC-022)
 * - Money in integer minor units (`1999` = $19.99), never floating point
 * - `snake_case`, plural table names
 * - Every FK's deletion behavior is explicit (DEC-018) — none left to defaults
 */

import { relations, sql } from "drizzle-orm";
import {
  AnyPgColumn,
  boolean,
  check,
  customType,
  index,
  integer,
  pgEnum,
  pgSequence,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

/**
 * PostgreSQL `tsvector` for full-text search (DEC-011). Not a core Drizzle
 * column type — declared here so the search column stays in the normal
 * schema → drizzle-kit migration flow.
 */
const tsvector = customType<{ data: string }>({
  dataType: () => "tsvector",
});

/**
 * Enums
 */

export const userRoleEnum = pgEnum("user_role", ["customer", "admin"]);

export const productStatusEnum = pgEnum("product_status", [
  "draft",
  "published",
]);

export const orderStatusEnum = pgEnum("order_status", [
  "pending",
  "paid",
  "cancelled",
  "shipped",
  "delivered",
]);

export const paymentStatusEnum = pgEnum("payment_status", [
  "pending",
  "succeeded",
  "failed",
  "expired",
]);

/**
 * Human-readable order numbers (DEC-034), displayed as `ORD-1001`. Declared as
 * a sequence so the migration creates it; gaps are expected.
 */
export const orderNumberSequence = pgSequence("order_number_seq", {
  startWith: 1000,
});

/**
 * Users
 */

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  // NOTE on naming below: better-auth's drizzle adapter matches model fields
  // (name, email, emailVerified, image, createdAt, updatedAt) by the JS
  // property key you use here — NOT by the db column string. session/account
  // already follow this (expiresAt, userId, etc.); users previously didn't,
  // which would have made emailVerified/createdAt invisible to better-auth.
  // Required by better-auth's core `user` model (see auth-schema.ts CLI
  // output) — do not remove even though they weren't in the original ERD.
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  role: userRoleEnum("role").notNull().default("customer"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" })
    .notNull()
    .defaultNow(),
});

/**
 * Better Auth Tables
 *
 * Note: These tables use `text` for primary keys as required by `better-auth`,
 * which is a documented exception (DEC-022) to the project's UUID-everywhere convention.
 */

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at", { withTimezone: true, mode: "date" }).notNull(),
    token: text("token").notNull().unique(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" })
      .defaultNow() // required for INSERT — $onUpdate only fires on UPDATE, not INSERT
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [index("session_userId_idx").on(table.userId)],
);

export const account = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    password: text("password"),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true, mode: "date" }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true, mode: "date" }),
    scope: text("scope"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" })
      .defaultNow() // required for INSERT — $onUpdate only fires on UPDATE, not INSERT
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("account_userId_idx").on(table.userId),
    unique("account_provider_account_unique").on(table.providerId, table.accountId),
  ],
);

export const verification = pgTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true, mode: "date" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [index("verification_identifier_idx").on(table.identifier)],
);

/**
 * Categories
 *
 * Parent-child hierarchy via nullable `parent_id`. Deleting a parent promotes
 * children to top-level (SET NULL, DEC-018). Cycle prevention in `parent_id`
 * is an app-level rule — not enforceable by the schema.
 *
 * `parent_id` is indexed because category trees are traversed by parent
 * lookups on every storefront navigation render.
 */

export const categories = pgTable(
  "categories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    slug: text("slug").notNull().unique(),
    parent_id: uuid("parent_id").references((): AnyPgColumn => categories.id, {
      onDelete: "set null",
    }),
    created_at: timestamp("created_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("categories_parent_id_idx").on(table.parent_id)],
);

/**
 * Products
 *
 * DEC-015: three orthogonal status fields, not one enum. "Purchasable" is
 * `status = 'published' AND is_disabled = false AND deleted_at IS NULL` —
 * enforced in queries, never in the schema.
 *
 * DEC-016: no price, SKU, or stock column here, ever — they live on variants.
 *
 * DEC-019: the "≥1 category" and "≥1 variant" invariants are validated at the
 * draft→published transition, not at creation — a draft product may
 * legitimately have zero of either mid-edit.
 *
 * The partial index backs the purchasable check directly; without it every
 * catalog listing query sequential-scans once real data volume exists.
 */

export const products = pgTable(
  "products",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    slug: text("slug").notNull().unique(),
    description: text("description"),
    status: productStatusEnum("status").notNull().default("draft"),
    is_disabled: boolean("is_disabled").notNull().default(false),
    deleted_at: timestamp("deleted_at", { withTimezone: true, mode: "date" }),
    // DEC-011 full-text search over product name + description ONLY (clarified
    // scope: option values are not searched in V1). PostgreSQL maintains this
    // generated column on every write path — services, seeds, imports, raw
    // inserts — and backfills it when the migration adds it, so the vectors
    // can never drift from the row. Application-level maintenance was the
    // alternative (matching "services own writes") but would silently miss any
    // non-service write. `english` config gives stemming; queries must use the
    // same config (see storefront-service).
    search_vector: tsvector("search_vector").generatedAlwaysAs(
      sql`to_tsvector('english', "name" || ' ' || coalesce("description", ''))`,
    ),
    created_at: timestamp("created_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("products_purchasable_idx")
      .on(table.status, table.is_disabled)
      .where(sql`${table.deleted_at} IS NULL`),
    index("products_search_vector_idx").using("gin", table.search_vector),
  ],
);

/**
 * Product ↔ Category join table.
 *
 * Every *published* product must have ≥1 row here (PRD Business Rule;
 * enforced at publish time per DEC-019 — a join table cannot enforce a
 * minimum). `category_id` uses RESTRICT so a category delete cannot silently
 * drop a published product below that minimum — Catalog must reassign or
 * block the deletion (DEC-018).
 *
 * Pure join table: `created_at` only, no `updated_at` — a join row has
 * nothing to edit; you delete and reinsert instead.
 */

export const productCategories = pgTable(
  "product_categories",
  {
    product_id: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    category_id: uuid("category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "restrict" }),
    created_at: timestamp("created_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.product_id, table.category_id] }),
    index("product_categories_category_id_idx").on(table.category_id),
  ],
);

/**
 * Collections
 *
 * Curated, manually ordered product groupings (e.g. "Summer Picks", "Staff Favorites").
 * Unlike categories, products have no minimum collection requirement and collections
 * do not form a hierarchy.
 *
 * `is_published` controls public visibility; unpublished collections are hidden
 * on the storefront.
 */
export const collections = pgTable(
  "collections",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    slug: text("slug").notNull().unique(),
    description: text("description"),
    is_published: boolean("is_published").notNull().default(false),
    created_at: timestamp("created_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("collections_is_published_idx").on(table.is_published),
  ],
);

/**
 * Collection ↔ Product join table.
 *
 * Many-to-many relationship with manual position `sort_order` (0..n-1).
 * Deleting a collection cascades and removes its membership rows; deleting
 * a product cascades and removes its membership rows (DEC-044).
 */
export const collectionProducts = pgTable(
  "collection_products",
  {
    collection_id: uuid("collection_id")
      .notNull()
      .references(() => collections.id, { onDelete: "cascade" }),
    product_id: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    sort_order: integer("sort_order").notNull().default(0),
    created_at: timestamp("created_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.collection_id, table.product_id] }),
    index("collection_products_collection_sort_idx").on(
      table.collection_id,
      table.sort_order,
    ),
    index("collection_products_product_id_idx").on(table.product_id),
  ],
);

/**
 * Homepage content (singleton row).
 *
 * Stores hero banner copy and call-to-action button configuration.
 * Constrained to id = 1 via CHECK constraint.
 */
export const homepageContent = pgTable(
  "homepage_content",
  {
    id: smallint("id").primaryKey().default(1),
    hero_heading: text("hero_heading").notNull(),
    hero_subheading: text("hero_subheading"),
    cta_label: text("cta_label"),
    cta_href: text("cta_href"),
    hero_image_public_id: text("hero_image_public_id"),
    hero_image_url: text("hero_image_url"),
    updated_at: timestamp("updated_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check("homepage_content_singleton", sql`${table.id} = 1`),
    check(
      "homepage_content_cta_pair",
      sql`(${table.cta_label} IS NULL AND ${table.cta_href} IS NULL) OR (${table.cta_label} IS NOT NULL AND ${table.cta_href} IS NOT NULL)`,
    ),
    check(
      "homepage_content_hero_image_pair",
      sql`(${table.hero_image_public_id} IS NULL AND ${table.hero_image_url} IS NULL) OR (${table.hero_image_public_id} IS NOT NULL AND ${table.hero_image_url} IS NOT NULL)`,
    ),
  ],
);

/**
 * Homepage featured collections.
 *
 * Curated list of collections displayed on the storefront home page.
 * Enforced to max 4 collections at the service layer.
 * Cascade deletion when a collection is deleted.
 */
export const homepageFeaturedCollections = pgTable(
  "homepage_featured_collections",
  {
    collection_id: uuid("collection_id")
      .primaryKey()
      .references(() => collections.id, { onDelete: "cascade" }),
    sort_order: integer("sort_order").notNull(),
  },
  (table) => [
    index("homepage_featured_collections_sort_order_idx").on(table.sort_order),
  ],
);

/**
 * Product images.
 *
 * DEC-009: Cloudinary only. Stores the reference (public ID, URL) — no image
 * files in PostgreSQL.
 *
 * `product_id` is indexed because every storefront product page fetches its
 * image gallery by product.
 */

export const productImages = pgTable(
  "product_images",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    product_id: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    cloudinary_public_id: text("cloudinary_public_id").notNull(),
    url: text("url").notNull(),
    alt_text: text("alt_text"),
    sort_order: integer("sort_order").notNull().default(0),
    created_at: timestamp("created_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("product_images_product_id_idx").on(table.product_id)],
);

/**
 * Product options.
 *
 * DEC-003: attribute-based catalog. Options (e.g. "Size", "Color") belong to
 * a product; no two options within a product share a name.
 *
 * `product_id` is indexed because a product's option set is fetched on every
 * product page and admin edit form.
 *
 * Both timestamps: option names can genuinely be renamed after creation.
 */

export const productOptions = pgTable(
  "product_options",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    product_id: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    created_at: timestamp("created_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique("product_options_product_id_name_unique").on(
      table.product_id,
      table.name,
    ),
    index("product_options_product_id_idx").on(table.product_id),
  ],
);

/**
 * Product option values.
 *
 * Values within an option (e.g. "S", "Blue") must be unique per option.
 *
 * `option_id` is indexed because an option's values are fetched whenever the
 * option is loaded.
 *
 * Both timestamps: option values can genuinely be renamed after creation.
 */

export const productOptionValues = pgTable(
  "product_option_values",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    option_id: uuid("option_id")
      .notNull()
      .references(() => productOptions.id, { onDelete: "cascade" }),
    value: text("value").notNull(),
    created_at: timestamp("created_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique("product_option_values_option_id_value_unique").on(
      table.option_id,
      table.value,
    ),
    index("product_option_values_option_id_idx").on(table.option_id),
  ],
);

/**
 * Variants.
 *
 * DEC-016: every product has ≥1 variant, always — price and SKU live here,
 * never on products.
 *
 * DEC-018: `product_id` uses RESTRICT so a hard product delete cannot
 * silently orphan historical order line items (Phase C).
 *
 * DEC-017: `image_id` is a nullable reference to one representative image
 * from the product's set (SET NULL on image delete). Enforcing that the image
 * belongs to the same product is an app-level rule, not this FK.
 *
 * DEC-019: the ≥1-variant invariant is validated at publish time, not
 * creation time — a draft product may have zero variants mid-edit.
 *
 * DEC-020: `price` is integer minor units in a single implicit currency,
 * configured at the application level — no per-row currency column.
 *
 * `price >= 0` CHECK is the same defense-in-depth backstop as inventory's
 * quantity check — never the app's actual validation path, just a floor
 * against a bad migration or import script.
 *
 * `product_id` is indexed because every storefront product page fetches its
 * variants by product.
 */

export const variants = pgTable(
  "variants",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    product_id: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "restrict" }),
    sku: text("sku").notNull().unique(),
    price: integer("price").notNull(),
    image_id: uuid("image_id").references(() => productImages.id, {
      onDelete: "set null",
    }),
    created_at: timestamp("created_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("variants_product_id_idx").on(table.product_id),
    check("variants_price_nonnegative", sql`${table.price} >= 0`),
  ],
);

/**
 * Variant ↔ Option value join table.
 *
 * The set of `option_value_id`s per variant must be unique within a product
 * (app-level rule; not expressible as a schema constraint on this join table).
 * `option_value_id` uses RESTRICT so a value still referenced by a variant
 * cannot be deleted out from under it (DEC-018).
 *
 * Pure join table: `created_at` only, no `updated_at` — a join row has
 * nothing to edit; you delete and reinsert instead.
 */

export const variantOptionValues = pgTable(
  "variant_option_values",
  {
    variant_id: uuid("variant_id")
      .notNull()
      .references(() => variants.id, { onDelete: "cascade" }),
    option_value_id: uuid("option_value_id")
      .notNull()
      .references(() => productOptionValues.id, { onDelete: "restrict" }),
    created_at: timestamp("created_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.variant_id, table.option_value_id] }),
    index("variant_option_values_option_value_id_idx").on(
      table.option_value_id,
    ),
  ],
);

/**
 * Inventory.
 *
 * DEC-014: deliberately a separate table from `variants`, one-to-one via the
 * unique FK. CASCADE (DEC-018): stock rows are meaningless without their
 * variant. The CHECK `quantity >= 0` is a defense-in-depth backstop only —
 * the application must never rely on the database to catch under-stock.
 */

export const inventory = pgTable(
  "inventory",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    variant_id: uuid("variant_id")
      .notNull()
      .unique()
      .references(() => variants.id, { onDelete: "cascade" }),
    quantity: integer("quantity").notNull().default(0),
    low_stock_threshold: integer("low_stock_threshold").notNull().default(0),
    created_at: timestamp("created_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check("inventory_quantity_nonnegative", sql`${table.quantity} >= 0`),
  ],
);

/**
 * Carts
 *
 * DEC-033: one live cart per identity — a signed-in customer (`user_id`) or a
 * guest identified by the SHA-256 hash of an httpOnly cookie token
 * (`token_hash`). `num_nonnulls = 1` makes "exactly one of the two" a database
 * rule; `NULL`s are distinct under both unique constraints, so customer and
 * guest carts do not collide.
 *
 * No automatic expiry in V1 (no cron): abandoned guest carts accumulate.
 */

export const carts = pgTable(
  "carts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    user_id: uuid("user_id")
      .unique()
      .references(() => users.id, { onDelete: "cascade" }),
    token_hash: text("token_hash").unique(),
    created_at: timestamp("created_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      "carts_identity_exclusive",
      sql`num_nonnulls(${table.user_id}, ${table.token_hash}) = 1`,
    ),
  ],
);

export type Cart = typeof carts.$inferSelect;

/**
 * Cart items.
 *
 * The composite PK is one line per variant per cart, so quantity is absolute
 * and duplicate lines are impossible; it also serves every `WHERE cart_id = ?`
 * read. No price column, ever — totals are computed live from
 * `variants.price` (DEC-033).
 *
 * The lower/upper quantity bounds are implementation guards only; the real
 * availability check is at checkout.
 */

export const cartItems = pgTable(
  "cart_items",
  {
    cart_id: uuid("cart_id")
      .notNull()
      .references(() => carts.id, { onDelete: "cascade" }),
    variant_id: uuid("variant_id")
      .notNull()
      .references(() => variants.id, { onDelete: "cascade" }),
    quantity: integer("quantity").notNull(),
    created_at: timestamp("created_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.cart_id, table.variant_id] }),
    index("cart_items_variant_id_idx").on(table.variant_id),
    check("cart_items_quantity_positive", sql`${table.quantity} > 0`),
    check("cart_items_quantity_max", sql`${table.quantity} <= 999`),
  ],
);

export type CartItem = typeof cartItems.$inferSelect;

/**
 * Orders
 *
 * DEC-034: an immutable snapshot of a purchase attempt. `user_id` is nullable
 * and SET NULL on account deletion so order history survives; guest orders are
 * identified by a unique `access_token` instead. `cart_id` is an operational
 * reference (cleared on payment) and also SET NULL, not part of the snapshot.
 *
 * `order_number` comes from `order_number_seq`; gaps are expected.
 */

export const orders = pgTable(
  "orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    order_number: integer("order_number")
      .notNull()
      .unique()
      .default(sql`nextval('order_number_seq')`),
    user_id: uuid("user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    email: text("email").notNull(),
    status: orderStatusEnum("status").notNull().default("pending"),
    subtotal: integer("subtotal").notNull(),
    shipping_total: integer("shipping_total").notNull(),
    total: integer("total").notNull(),
    shipping_name: text("shipping_name").notNull(),
    shipping_line1: text("shipping_line1").notNull(),
    shipping_line2: text("shipping_line2"),
    shipping_city: text("shipping_city").notNull(),
    shipping_region: text("shipping_region"),
    shipping_postal_code: text("shipping_postal_code").notNull(),
    shipping_country: text("shipping_country").notNull(),
    access_token: text("access_token").unique(),
    // DEC-054: when a guest last requested a replacement order link. The
    // cooldown is evaluated against the database clock, so it is immune to
    // host clock skew. Null until the first confirmed resend.
    link_sent_at: timestamp("link_sent_at", {
      withTimezone: true,
      mode: "date",
    }),
    cart_id: uuid("cart_id").references(() => carts.id, {
      onDelete: "set null",
    }),
    paid_at: timestamp("paid_at", { withTimezone: true, mode: "date" }),
    created_at: timestamp("created_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("orders_user_id_created_at_idx").on(
      table.user_id,
      table.created_at.desc(),
    ),
    // Backs admin dashboard sales windows & 14-day revenue chart (PERF-002).
    index("orders_status_paid_at_idx").on(table.status, table.paid_at),
    // Backs /admin/orders and dashboard recentOrders newest-first scans (PERF-002).
    index("orders_created_at_order_number_idx").on(
      table.created_at.desc(),
      table.order_number.desc(),
    ),
    // Supports the verified-email guest-order claim (DEC-052): a single
    // `lower(email)` lookup restricted to unclaimed rows.
    index("orders_guest_email_lower_idx")
      .on(sql`lower(${table.email})`)
      .where(sql`${table.user_id} IS NULL`),
    index("orders_cart_id_idx").on(table.cart_id),
    check("orders_subtotal_nonnegative", sql`${table.subtotal} >= 0`),
    check(
      "orders_shipping_total_nonnegative",
      sql`${table.shipping_total} >= 0`,
    ),
    check(
      "orders_total_matches_sum",
      sql`${table.total} = ${table.subtotal} + ${table.shipping_total}`,
    ),
  ],
);

export type Order = typeof orders.$inferSelect;

/**
 * Order items.
 *
 * Immutable snapshot: display data is copied at creation and never joined
 * live. `variant_id` is RESTRICT so a variant with order history cannot be
 * hard-deleted (DEC-018). No `updated_at` — a purchased line never changes.
 */

export const orderItems = pgTable(
  "order_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    order_id: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    variant_id: uuid("variant_id")
      .notNull()
      .references(() => variants.id, { onDelete: "restrict" }),
    product_name: text("product_name").notNull(),
    variant_sku: text("variant_sku").notNull(),
    option_label: text("option_label"),
    unit_price: integer("unit_price").notNull(),
    quantity: integer("quantity").notNull(),
    created_at: timestamp("created_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique("order_items_order_id_variant_id_unique").on(
      table.order_id,
      table.variant_id,
    ),
    index("order_items_variant_id_idx").on(table.variant_id),
    check("order_items_unit_price_nonnegative", sql`${table.unit_price} >= 0`),
    check("order_items_quantity_positive", sql`${table.quantity} > 0`),
  ],
);

export type OrderItem = typeof orderItems.$inferSelect;

/**
 * Payments
 *
 * One payment attempt per order (unique `order_id`); a retry creates a new
 * order, not a second payment row. Provider ids are nullable in the brief
 * window before Stripe returns them, and unique so webhook lookups are
 * idempotent.
 */

export const payments = pgTable(
  "payments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    order_id: uuid("order_id")
      .notNull()
      .unique()
      .references(() => orders.id, { onDelete: "cascade" }),
    status: paymentStatusEnum("status").notNull().default("pending"),
    amount: integer("amount").notNull(),
    provider_session_id: text("provider_session_id").unique(),
    provider_payment_intent_id: text("provider_payment_intent_id").unique(),
    created_at: timestamp("created_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check("payments_amount_nonnegative", sql`${table.amount} >= 0`),
  ],
);

export type Payment = typeof payments.$inferSelect;

/**
 * Stripe events
 *
 * Processed-webhook ledger (DEC-035). The unique `provider_event_id` makes
 * `INSERT … ON CONFLICT DO NOTHING` a race-free claim; the UUID `id` preserves
 * the project's PK convention. Existence means "processed" — the row is
 * written in the same transaction as the state change it guards.
 */

export const stripeEvents = pgTable("stripe_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  provider_event_id: text("provider_event_id").notNull().unique(),
  type: text("type").notNull(),
  processed_at: timestamp("processed_at", {
    withTimezone: true,
    mode: "date",
  })
    .notNull()
    .defaultNow(),
});

export type StripeEvent = typeof stripeEvents.$inferSelect;

/**
 * Relations
 *
 * Drizzle `relations()` enable `{ with: { ... } }` relational queries so
 * Catalog's service layer can fetch a product with its variants, images,
 * options, and categories in one call instead of hand-writing every join.
 */

export const usersRelations = relations(users, ({ many }) => ({
  sessions: many(session),
  accounts: many(account),
}));

export const sessionRelations = relations(session, ({ one }) => ({
  user: one(users, {
    fields: [session.userId],
    references: [users.id],
  }),
}));

export const accountRelations = relations(account, ({ one }) => ({
  user: one(users, {
    fields: [account.userId],
    references: [users.id],
  }),
}));

export const categoriesRelations = relations(categories, ({ one, many }) => ({
  parent: one(categories, {
    fields: [categories.parent_id],
    references: [categories.id],
  }),
  children: many(categories),
  products: many(productCategories),
}));

export const productsRelations = relations(products, ({ many }) => ({
  categories: many(productCategories),
  images: many(productImages),
  options: many(productOptions),
  variants: many(variants),
  collections: many(collectionProducts),
}));

export const collectionsRelations = relations(collections, ({ many, one }) => ({
  products: many(collectionProducts),
  homepageFeatured: one(homepageFeaturedCollections),
}));

export const homepageFeaturedCollectionsRelations = relations(
  homepageFeaturedCollections,
  ({ one }) => ({
    collection: one(collections, {
      fields: [homepageFeaturedCollections.collection_id],
      references: [collections.id],
    }),
  }),
);

export const collectionProductsRelations = relations(
  collectionProducts,
  ({ one }) => ({
    collection: one(collections, {
      fields: [collectionProducts.collection_id],
      references: [collections.id],
    }),
    product: one(products, {
      fields: [collectionProducts.product_id],
      references: [products.id],
    }),
  }),
);

export const productCategoriesRelations = relations(
  productCategories,
  ({ one }) => ({
    product: one(products, {
      fields: [productCategories.product_id],
      references: [products.id],
    }),
    category: one(categories, {
      fields: [productCategories.category_id],
      references: [categories.id],
    }),
  }),
);

export const productImagesRelations = relations(
  productImages,
  ({ one }) => ({
    product: one(products, {
      fields: [productImages.product_id],
      references: [products.id],
    }),
  }),
);

export const productOptionsRelations = relations(
  productOptions,
  ({ one, many }) => ({
    product: one(products, {
      fields: [productOptions.product_id],
      references: [products.id],
    }),
    values: many(productOptionValues),
  }),
);

export const productOptionValuesRelations = relations(
  productOptionValues,
  ({ one, many }) => ({
    option: one(productOptions, {
      fields: [productOptionValues.option_id],
      references: [productOptions.id],
    }),
    variants: many(variantOptionValues),
  }),
);

export const variantsRelations = relations(variants, ({ one, many }) => ({
  product: one(products, {
    fields: [variants.product_id],
    references: [products.id],
  }),
  image: one(productImages, {
    fields: [variants.image_id],
    references: [productImages.id],
  }),
  optionValues: many(variantOptionValues),
  inventory: one(inventory, {
    fields: [variants.id],
    references: [inventory.variant_id],
  }),
}));

export const variantOptionValuesRelations = relations(
  variantOptionValues,
  ({ one }) => ({
    variant: one(variants, {
      fields: [variantOptionValues.variant_id],
      references: [variants.id],
    }),
    optionValue: one(productOptionValues, {
      fields: [variantOptionValues.option_value_id],
      references: [productOptionValues.id],
    }),
  }),
);

export const inventoryRelations = relations(inventory, ({ one }) => ({
  variant: one(variants, {
    fields: [inventory.variant_id],
    references: [variants.id],
  }),
}));