-- Drain old fulfillment, transfers and sponsor reconciliation before this transaction.
LOCK TABLE "wanjiedaoyou_sponsorship_orders", "wanjiedaoyou_sponsorship_subscription_terms" IN ACCESS EXCLUSIVE MODE;
--> statement-breakpoint
-- Reject conflicting historical terms rather than choosing an owner or merging time.
CREATE UNIQUE INDEX "sponsorship_terms_role_plan_uidx" ON "wanjiedaoyou_sponsorship_subscription_terms" USING btree ("cultivator_id","plan_key");
--> statement-breakpoint
UPDATE "wanjiedaoyou_sponsorship_subscription_terms"
SET baseline_cultivator_id = cultivator_id, baseline_starts_at = starts_at, baseline_ends_at = ends_at;
--> statement-breakpoint
UPDATE "wanjiedaoyou_sponsorship_orders" SET settlement_version = 1
WHERE fulfillment_status IN ('fulfilled', 'revoked');
--> statement-breakpoint
DROP INDEX "sponsorship_terms_provider_user_plan_uidx";
