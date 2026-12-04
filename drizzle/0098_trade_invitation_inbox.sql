ALTER TABLE "wanjiedaoyou_friend_trades" ADD COLUMN "invite_read_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "friend_trades_live_recipient_idx" ON "wanjiedaoyou_friend_trades" USING btree ("recipient_id","expires_at") WHERE "wanjiedaoyou_friend_trades"."status" IN ('invited', 'open');--> statement-breakpoint
CREATE INDEX "friend_trades_live_sender_idx" ON "wanjiedaoyou_friend_trades" USING btree ("sender_id","expires_at") WHERE "wanjiedaoyou_friend_trades"."status" IN ('invited', 'open');--> statement-breakpoint
CREATE INDEX "friend_trades_live_expiry_idx" ON "wanjiedaoyou_friend_trades" USING btree ("expires_at") WHERE "wanjiedaoyou_friend_trades"."status" IN ('invited', 'open');
--> statement-breakpoint
-- Pending invitations now live in the inbox. Keep the seats for open exchanges.
DELETE FROM "wanjiedaoyou_friend_trade_seats" s
USING "wanjiedaoyou_friend_trades" t
WHERE s."trade_id" = t."id" AND t."status" = 'invited';
