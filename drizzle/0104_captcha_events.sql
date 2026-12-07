CREATE TABLE "wanjiedaoyou_captcha_event_details" (
	"event_id" uuid PRIMARY KEY NOT NULL,
	"expires_at" timestamp (3) with time zone NOT NULL,
	"user_agent" varchar(512),
	"ip" "inet"
);
--> statement-breakpoint
CREATE TABLE "wanjiedaoyou_captcha_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"occurred_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"scene_id" varchar(64) NOT NULL,
	"stage" varchar(12) NOT NULL,
	"outcome" varchar(12) NOT NULL,
	"reason" varchar(32),
	"reason_code" varchar(64),
	"policy_version" varchar(16) NOT NULL,
	"challenge_ref" varchar(32),
	"server_ms" integer,
	"challenge_age_ms" integer,
	"browser" varchar(64),
	"os" varchar(64),
	"device" varchar(32),
	"ip_network" "cidr",
	"ip_source" varchar(12),
	"signals" jsonb,
	"account_id" uuid,
	"match_week" date,
	"question_position" integer,
	CONSTRAINT "captcha_events_stage_outcome_check" CHECK (("wanjiedaoyou_captcha_events"."stage" = 'challenge' and "wanjiedaoyou_captcha_events"."outcome" in ('issued', 'unavailable')) or ("wanjiedaoyou_captcha_events"."stage" = 'redeem' and "wanjiedaoyou_captcha_events"."outcome" in ('passed', 'rejected', 'unavailable')))
);
--> statement-breakpoint
ALTER TABLE "wanjiedaoyou_captcha_event_details" ADD CONSTRAINT "wanjiedaoyou_captcha_event_details_event_id_wanjiedaoyou_captcha_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."wanjiedaoyou_captcha_events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "captcha_event_details_expiry_idx" ON "wanjiedaoyou_captcha_event_details" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "captcha_events_time_idx" ON "wanjiedaoyou_captcha_events" USING btree ("occurred_at","id");--> statement-breakpoint
CREATE INDEX "captcha_events_scene_time_idx" ON "wanjiedaoyou_captcha_events" USING btree ("scene_id","occurred_at","id");--> statement-breakpoint
CREATE INDEX "captcha_events_outcome_time_idx" ON "wanjiedaoyou_captcha_events" USING btree ("outcome","occurred_at","id");