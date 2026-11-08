CREATE TABLE "homepage_content" (
	"id" smallint PRIMARY KEY DEFAULT 1 NOT NULL,
	"hero_heading" text NOT NULL,
	"hero_subheading" text,
	"cta_label" text,
	"cta_href" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "homepage_content_singleton" CHECK ("homepage_content"."id" = 1),
	CONSTRAINT "homepage_content_cta_pair" CHECK (("homepage_content"."cta_label" IS NULL AND "homepage_content"."cta_href" IS NULL) OR ("homepage_content"."cta_label" IS NOT NULL AND "homepage_content"."cta_href" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "homepage_featured_collections" (
	"collection_id" uuid PRIMARY KEY NOT NULL,
	"sort_order" integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE "homepage_featured_collections" ADD CONSTRAINT "homepage_featured_collections_collection_id_collections_id_fk" FOREIGN KEY ("collection_id") REFERENCES "public"."collections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "homepage_featured_collections_sort_order_idx" ON "homepage_featured_collections" USING btree ("sort_order");