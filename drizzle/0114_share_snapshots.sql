CREATE TABLE "wanjiedaoyou_share_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"token" varchar(22) NOT NULL,
	"user_id" uuid NOT NULL,
	"cultivator_id" uuid NOT NULL,
	"template" varchar(48) NOT NULL,
	"subject_id" uuid NOT NULL,
	"content_hash" varchar(64) NOT NULL,
	"status" varchar(16) NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"published_at" timestamp with time zone,
	"lease_until" timestamp (3) with time zone,
	CONSTRAINT "wanjiedaoyou_share_snapshots_token_unique" UNIQUE("token"),
	CONSTRAINT "share_snapshot_status" CHECK ("wanjiedaoyou_share_snapshots"."status" in ('pending', 'published', 'failed', 'removed')),
	CONSTRAINT "share_snapshot_template" CHECK ("wanjiedaoyou_share_snapshots"."template" in ('cultivator_portrait_v1', 'beast_aptitude_v1')),
	CONSTRAINT "share_snapshot_token" CHECK ("wanjiedaoyou_share_snapshots"."token" ~ '^[A-Za-z0-9_-]{22}$')
);
--> statement-breakpoint
CREATE UNIQUE INDEX "share_snapshot_content_idx" ON "wanjiedaoyou_share_snapshots" USING btree ("cultivator_id","template","subject_id","content_hash");--> statement-breakpoint
CREATE INDEX "share_snapshot_account_idx" ON "wanjiedaoyou_share_snapshots" USING btree ("user_id","created_at");