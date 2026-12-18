CREATE TABLE "wanjiedaoyou_growth_daily_stats" (
	"day" date NOT NULL,
	"metric" varchar(64) NOT NULL,
	"channel" varchar(64) NOT NULL,
	"total" integer NOT NULL,
	CONSTRAINT "wanjiedaoyou_growth_daily_stats_day_metric_channel_pk" PRIMARY KEY("day","metric","channel")
);
--> statement-breakpoint
CREATE TABLE "wanjiedaoyou_player_activity_daily" (
	"user_id" uuid NOT NULL,
	"activity_date" date NOT NULL,
	"first_active_at" timestamp with time zone NOT NULL,
	"first_activity_type" varchar(64) NOT NULL,
	CONSTRAINT "wanjiedaoyou_player_activity_daily_user_id_activity_date_pk" PRIMARY KEY("user_id","activity_date")
);
--> statement-breakpoint
CREATE TABLE "wanjiedaoyou_player_milestones" (
	"user_id" uuid NOT NULL,
	"milestone" varchar(64) NOT NULL,
	"achieved_at" timestamp with time zone NOT NULL,
	CONSTRAINT "wanjiedaoyou_player_milestones_user_id_milestone_pk" PRIMARY KEY("user_id","milestone")
);
--> statement-breakpoint
CREATE INDEX "player_activity_date_idx" ON "wanjiedaoyou_player_activity_daily" USING btree ("activity_date","user_id");--> statement-breakpoint
CREATE INDEX "player_milestone_time_idx" ON "wanjiedaoyou_player_milestones" USING btree ("milestone","achieved_at");