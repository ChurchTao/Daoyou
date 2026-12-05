CREATE TABLE "wanjiedaoyou_wanderer_item_sales" (
	"window_id" varchar(40) NOT NULL,
	"product_id" varchar(160) NOT NULL,
	"sales" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "wanjiedaoyou_wanderer_item_sales_window_id_product_id_pk" PRIMARY KEY("window_id","product_id"),
	CONSTRAINT "wanderer_item_sales_count_check" CHECK ("wanjiedaoyou_wanderer_item_sales"."sales" >= 0)
);
--> statement-breakpoint
INSERT INTO "wanjiedaoyou_wanderer_item_sales" ("window_id", "product_id", "sales", "updated_at")
SELECT "window_id", 'random-superior-book', "sales", "updated_at"
FROM "wanjiedaoyou_wanderer_book_sales";
--> statement-breakpoint
COMMENT ON TABLE "wanjiedaoyou_wanderer_book_sales" IS '已废弃。旧版本的随机上品传承灵印销量；新版本的商人交易使用 wanjiedaoyou_wanderer_item_sales。';
