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
  pgTable,
  primaryKey,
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
}));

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