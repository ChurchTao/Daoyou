CREATE TABLE "wanjiedaoyou_auto_strategy_shares" (
	"code" varchar(12) PRIMARY KEY NOT NULL,
	"cultivator_id" uuid NOT NULL,
	"digest" varchar(64) NOT NULL,
	"snapshot" jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "wanjiedaoyou_auto_strategy_shares" ADD CONSTRAINT "wanjiedaoyou_auto_strategy_shares_cultivator_id_wanjiedaoyou_cultivators_id_fk" FOREIGN KEY ("cultivator_id") REFERENCES "public"."wanjiedaoyou_cultivators"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "auto_strategy_share_owner_digest" ON "wanjiedaoyou_auto_strategy_shares" USING btree ("cultivator_id","digest");