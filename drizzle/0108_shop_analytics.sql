CREATE TABLE "wanjiedaoyou_shop_analytics_queue" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"shop" text NOT NULL,
	"day" date NOT NULL,
	"item" uuid,
	"buyer" uuid
);
--> statement-breakpoint
CREATE TABLE "wanjiedaoyou_shop_analytics_state" (
	"shop" text PRIMARY KEY NOT NULL,
	"covered_from" date NOT NULL,
	"calibrated" date,
	"changed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wanjiedaoyou_shop_buyer_daily_stats" (
	"shop" text NOT NULL,
	"day" date NOT NULL,
	"item" uuid NOT NULL,
	"buyer" uuid NOT NULL,
	"purchases" bigint NOT NULL,
	"quantity" bigint NOT NULL,
	"spent" bigint NOT NULL,
	CONSTRAINT "wanjiedaoyou_shop_buyer_daily_stats_shop_day_item_buyer_pk" PRIMARY KEY("shop","day","item","buyer")
);
--> statement-breakpoint
CREATE TABLE "wanjiedaoyou_shop_item_daily_stats" (
	"shop" text NOT NULL,
	"day" date NOT NULL,
	"item" uuid NOT NULL,
	"name" text NOT NULL,
	"buyers" integer NOT NULL,
	"purchases" bigint NOT NULL,
	"quantity" bigint NOT NULL,
	"spent" bigint NOT NULL,
	CONSTRAINT "wanjiedaoyou_shop_item_daily_stats_shop_day_item_pk" PRIMARY KEY("shop","day","item")
);
--> statement-breakpoint
CREATE TABLE "wanjiedaoyou_shop_item_snapshots" (
	"shop" text NOT NULL,
	"period" text NOT NULL,
	"version" uuid NOT NULL,
	"item" uuid NOT NULL,
	"name" text NOT NULL,
	"status" text NOT NULL,
	"buyers" integer NOT NULL,
	"purchases" bigint NOT NULL,
	"quantity" bigint NOT NULL,
	"spent" bigint NOT NULL,
	"summary" jsonb NOT NULL,
	"detail" jsonb NOT NULL,
	CONSTRAINT "wanjiedaoyou_shop_item_snapshots_shop_period_item_pk" PRIMARY KEY("shop","period","item")
);
--> statement-breakpoint
CREATE TABLE "wanjiedaoyou_shop_analytics_snapshots" (
	"shop" text NOT NULL,
	"period" text NOT NULL,
	"version" uuid NOT NULL,
	"through" timestamp with time zone NOT NULL,
	"overview" jsonb NOT NULL,
	CONSTRAINT "wanjiedaoyou_shop_analytics_snapshots_shop_period_pk" PRIMARY KEY("shop","period")
);
--> statement-breakpoint
ALTER TABLE "wanjiedaoyou_reputation_shop_purchases" ADD COLUMN "purchase_count" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "wanjiedaoyou_sect_shop_purchases" ADD COLUMN "purchase_count" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
CREATE INDEX "shop_buyer_expiry" ON "wanjiedaoyou_shop_buyer_daily_stats" USING btree ("day");--> statement-breakpoint
CREATE INDEX "shop_item_history" ON "wanjiedaoyou_shop_item_daily_stats" USING btree ("shop","item","day");--> statement-breakpoint
CREATE INDEX "shop_rank_purchases" ON "wanjiedaoyou_shop_item_snapshots" USING btree ("shop","period","purchases","item");--> statement-breakpoint
CREATE INDEX "shop_rank_buyers" ON "wanjiedaoyou_shop_item_snapshots" USING btree ("shop","period","buyers","item");--> statement-breakpoint
CREATE INDEX "shop_rank_spent" ON "wanjiedaoyou_shop_item_snapshots" USING btree ("shop","period","spent","item");--> statement-breakpoint
ALTER TABLE "wanjiedaoyou_reputation_shop_purchases" ADD CONSTRAINT "reputation_shop_positive_count" CHECK ("wanjiedaoyou_reputation_shop_purchases"."purchase_count" > 0);--> statement-breakpoint
ALTER TABLE "wanjiedaoyou_sect_shop_purchases" ADD CONSTRAINT "sect_shop_positive_count" CHECK ("wanjiedaoyou_sect_shop_purchases"."purchase_count" > 0);
--> statement-breakpoint
-- Exclude the partial oldest day under the former rolling retention policies.
INSERT INTO wanjiedaoyou_shop_analytics_state (shop, covered_from)
SELECT shop, (now() AT TIME ZONE 'Asia/Shanghai')::date - days
FROM (VALUES ('reputation',20),('sect',55)) AS old(shop,days);
--> statement-breakpoint
INSERT INTO wanjiedaoyou_shop_analytics_queue (shop, day)
SELECT shop, (now() AT TIME ZONE 'Asia/Shanghai')::date - n
FROM wanjiedaoyou_shop_analytics_state CROSS JOIN generate_series(0,89) n;
