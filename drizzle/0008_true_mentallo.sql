DROP INDEX "collections_slug_idx";--> statement-breakpoint
CREATE INDEX "orders_status_paid_at_idx" ON "orders" USING btree ("status","paid_at");--> statement-breakpoint
CREATE INDEX "orders_created_at_order_number_idx" ON "orders" USING btree ("created_at" DESC NULLS LAST,"order_number" DESC NULLS LAST);