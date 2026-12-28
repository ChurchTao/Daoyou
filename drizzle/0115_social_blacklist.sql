CREATE TABLE "wanjiedaoyou_social_blacklist" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"blocked_user_id" uuid NOT NULL,
	"reason" varchar(200),
	"target_name" varchar(100) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "social_blacklist_pair_uidx" ON "wanjiedaoyou_social_blacklist" USING btree ("user_id","blocked_user_id");--> statement-breakpoint
CREATE INDEX "social_blacklist_viewer_idx" ON "wanjiedaoyou_social_blacklist" USING btree ("blocked_user_id");