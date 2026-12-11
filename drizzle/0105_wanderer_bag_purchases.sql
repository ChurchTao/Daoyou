CREATE TABLE "wanjiedaoyou_wanderer_bag_purchases" (
	"cultivator_id" uuid NOT NULL,
	"window_id" varchar(40) NOT NULL,
	"product_id" varchar(160) NOT NULL,
	"purchases" integer NOT NULL,
	CONSTRAINT "wanderer_bag_purchases_pk" PRIMARY KEY("cultivator_id","window_id","product_id"),
	CONSTRAINT "wanderer_bag_purchases_count_check" CHECK ("wanjiedaoyou_wanderer_bag_purchases"."purchases" > 0)
);
--> statement-breakpoint
ALTER TABLE "wanjiedaoyou_wanderer_bag_purchases" ADD CONSTRAINT "wanderer_bag_purchases_cultivator_fk" FOREIGN KEY ("cultivator_id") REFERENCES "public"."wanjiedaoyou_cultivators"("id") ON DELETE cascade ON UPDATE no action;