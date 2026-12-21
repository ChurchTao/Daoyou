CREATE TABLE "wanjiedaoyou_sponsorship_subscription_grants" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"order_id" uuid NOT NULL,
	"term_id" uuid NOT NULL,
	"cultivator_id" uuid NOT NULL,
	"plan_key" varchar(64) NOT NULL,
	"months" integer NOT NULL,
	"days" integer NOT NULL,
	"effective_at" timestamp NOT NULL,
	"previous_ends_at" timestamp,
	"new_ends_at" timestamp,
	"revoked_at" timestamp,
	CONSTRAINT "wanjiedaoyou_sponsorship_subscription_grants_order_id_unique" UNIQUE("order_id")
);
--> statement-breakpoint
ALTER TABLE "wanjiedaoyou_sponsorship_subscription_terms" ALTER COLUMN "provider_user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "wanjiedaoyou_sponsorship_orders" ADD COLUMN "settlement_version" integer;--> statement-breakpoint
ALTER TABLE "wanjiedaoyou_sponsorship_subscription_terms" ADD COLUMN "baseline_cultivator_id" uuid;--> statement-breakpoint
ALTER TABLE "wanjiedaoyou_sponsorship_subscription_terms" ADD COLUMN "baseline_starts_at" timestamp;--> statement-breakpoint
ALTER TABLE "wanjiedaoyou_sponsorship_subscription_terms" ADD COLUMN "baseline_ends_at" timestamp;--> statement-breakpoint
ALTER TABLE "wanjiedaoyou_sponsorship_subscription_grants" ADD CONSTRAINT "wanjiedaoyou_sponsorship_subscription_grants_order_id_wanjiedaoyou_sponsorship_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."wanjiedaoyou_sponsorship_orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wanjiedaoyou_sponsorship_subscription_grants" ADD CONSTRAINT "wanjiedaoyou_sponsorship_subscription_grants_term_id_wanjiedaoyou_sponsorship_subscription_terms_id_fk" FOREIGN KEY ("term_id") REFERENCES "public"."wanjiedaoyou_sponsorship_subscription_terms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sponsorship_grants_term_idx" ON "wanjiedaoyou_sponsorship_subscription_grants" USING btree ("term_id","id");