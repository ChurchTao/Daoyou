ALTER TABLE "wanjiedaoyou_sponsorship_subscription_grants" ALTER COLUMN "order_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "wanjiedaoyou_sponsorship_subscription_grants" ALTER COLUMN "months" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "wanjiedaoyou_sponsorship_subscription_grants" ADD COLUMN "gift_id" uuid;--> statement-breakpoint
ALTER TABLE "wanjiedaoyou_sponsorship_subscription_grants" ADD COLUMN "gifted_by" uuid;--> statement-breakpoint
ALTER TABLE "wanjiedaoyou_sponsorship_subscription_grants" ADD COLUMN "gift_reason" varchar(200);--> statement-breakpoint
ALTER TABLE "wanjiedaoyou_sponsorship_subscription_grants" ADD CONSTRAINT "wanjiedaoyou_sponsorship_subscription_grants_gift_id_unique" UNIQUE("gift_id");--> statement-breakpoint
ALTER TABLE "wanjiedaoyou_sponsorship_subscription_grants" ADD CONSTRAINT "sponsorship_grant_source" CHECK (
      ("wanjiedaoyou_sponsorship_subscription_grants"."order_id" is not null and "wanjiedaoyou_sponsorship_subscription_grants"."months" is not null and "wanjiedaoyou_sponsorship_subscription_grants"."gift_id" is null and "wanjiedaoyou_sponsorship_subscription_grants"."gifted_by" is null and "wanjiedaoyou_sponsorship_subscription_grants"."gift_reason" is null)
      or ("wanjiedaoyou_sponsorship_subscription_grants"."order_id" is null and "wanjiedaoyou_sponsorship_subscription_grants"."months" is null and "wanjiedaoyou_sponsorship_subscription_grants"."gift_id" is not null and "wanjiedaoyou_sponsorship_subscription_grants"."gifted_by" is not null and "wanjiedaoyou_sponsorship_subscription_grants"."gift_reason" is not null and "wanjiedaoyou_sponsorship_subscription_grants"."days" between 1 and 3650)
    );