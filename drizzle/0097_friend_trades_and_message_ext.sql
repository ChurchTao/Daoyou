CREATE TABLE IF NOT EXISTS "wanjiedaoyou_friend_trades" (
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
CREATE TABLE IF NOT EXISTS "wanjiedaoyou_friend_trade_seats" (
	"cultivator_id" uuid PRIMARY KEY NOT NULL,
	"trade_id" uuid NOT NULL,
	CONSTRAINT "wanjiedaoyou_friend_trade_seats_trade_id_wanjiedaoyou_friend_trades_id_fk"
		FOREIGN KEY ("trade_id") REFERENCES "public"."wanjiedaoyou_friend_trades"("id") ON DELETE cascade ON UPDATE no action
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "friend_trade_seats_trade_idx" ON "wanjiedaoyou_friend_trade_seats" USING btree ("trade_id");
--> statement-breakpoint
ALTER TABLE "wanjiedaoyou_direct_messages" ADD COLUMN "ext" jsonb;
--> statement-breakpoint
-- Older development databases may have applied the original 0097 through 0099.
DO $migration$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_attribute WHERE attrelid = 'public.wanjiedaoyou_direct_messages'::regclass
      AND attname = 'showcase' AND NOT attisdropped
  ) THEN
    UPDATE "wanjiedaoyou_direct_messages" SET ext = showcase WHERE showcase IS NOT NULL;
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_attribute WHERE attrelid = 'public.wanjiedaoyou_direct_messages'::regclass
      AND attname = 'party_invite' AND NOT attisdropped
  ) THEN
    IF EXISTS (SELECT 1 FROM "wanjiedaoyou_direct_messages" WHERE ext IS NOT NULL AND party_invite IS NOT NULL) THEN
      RAISE EXCEPTION 'A direct message contains both a showcase and a party invitation';
    END IF;
    UPDATE "wanjiedaoyou_direct_messages"
       SET ext = jsonb_build_object('messageType', 'party_invite', 'payload', party_invite)
     WHERE party_invite IS NOT NULL;
  END IF;
END;
$migration$;
--> statement-breakpoint
ALTER TABLE "wanjiedaoyou_direct_messages" DROP COLUMN IF EXISTS "showcase", DROP COLUMN IF EXISTS "party_invite";
