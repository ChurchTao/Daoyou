CREATE TABLE "wanjiedaoyou_player_acquisitions" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"source" varchar(64) NOT NULL,
	"medium" varchar(64),
	"campaign" varchar(64),
	"content" varchar(64),
	"landing" varchar(64) NOT NULL,
	"touched_at" timestamp with time zone NOT NULL,
	"registered_at" timestamp with time zone NOT NULL
);
