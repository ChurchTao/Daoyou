CREATE TABLE "wanjiedaoyou_auction_buy_order_fills" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"request_id" uuid NOT NULL,
	"buy_order_id" uuid NOT NULL,
	"buyer_id" uuid NOT NULL,
	"seller_id" uuid NOT NULL,
	"item" jsonb NOT NULL,
	"unit_price" integer NOT NULL,
	"fee_amount" integer NOT NULL,
	"seller_amount" integer NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "wanjiedaoyou_auction_buy_orders" ADD COLUMN "book_version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "wanjiedaoyou_auction_buy_orders" ADD COLUMN "priority" bigserial NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "auction_buy_order_fill_request_idx" ON "wanjiedaoyou_auction_buy_order_fills" USING btree ("seller_id","request_id","buy_order_id");--> statement-breakpoint
CREATE INDEX "auction_buy_order_fill_order_idx" ON "wanjiedaoyou_auction_buy_order_fills" USING btree ("buy_order_id");--> statement-breakpoint
CREATE INDEX "auction_buy_order_fill_time_idx" ON "wanjiedaoyou_auction_buy_order_fills" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "auction_buy_order_exact_match_idx" ON "wanjiedaoyou_auction_buy_orders" USING btree ("book_version","status","target_definition_id","target_stack_key","price" DESC NULLS LAST,"priority") WHERE "wanjiedaoyou_auction_buy_orders"."target_mode" = 'exact';--> statement-breakpoint
CREATE INDEX "auction_buy_order_condition_match_idx" ON "wanjiedaoyou_auction_buy_orders" USING btree ("book_version","status","item_quality","price" DESC NULLS LAST,"priority") WHERE "wanjiedaoyou_auction_buy_orders"."target_mode" = 'condition';