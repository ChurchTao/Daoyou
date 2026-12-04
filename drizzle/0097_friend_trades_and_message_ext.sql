CREATE TABLE "wanjiedaoyou_friend_trades" (
	"id" uuid PRIMARY KEY NOT NULL,
	"sender_id" uuid NOT NULL,
	"recipient_id" uuid NOT NULL,
	"sender" jsonb NOT NULL,
	"recipient" jsonb NOT NULL,
	"status" text NOT NULL,
	"revision" integer DEFAULT 0 NOT NULL,
	"offer_revision" integer DEFAULT 0 NOT NULL,
	"notice" text,
	"expires_at" timestamp with time zone NOT NULL,
	"completed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "wanjiedaoyou_friend_trade_seats" (
	"cultivator_id" uuid PRIMARY KEY NOT NULL,
	"trade_id" uuid NOT NULL,
	CONSTRAINT "wanjiedaoyou_friend_trade_seats_trade_id_wanjiedaoyou_friend_trades_id_fk"
		FOREIGN KEY ("trade_id") REFERENCES "public"."wanjiedaoyou_friend_trades"("id") ON DELETE cascade ON UPDATE no action
);
--> statement-breakpoint
CREATE INDEX "friend_trade_seats_trade_idx" ON "wanjiedaoyou_friend_trade_seats" USING btree ("trade_id");
--> statement-breakpoint
ALTER TABLE "wanjiedaoyou_direct_messages" ADD COLUMN "ext" jsonb;
