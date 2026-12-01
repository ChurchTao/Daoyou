CREATE TABLE "wanjiedaoyou_cultivator_attribute_plans" (
	"cultivator_id" uuid NOT NULL,
	"slot" integer NOT NULL,
	"vitality" integer NOT NULL,
	"strength" integer NOT NULL,
	"spirit" integer NOT NULL,
	"endurance" integer NOT NULL,
	"speed" integer NOT NULL,
	"willpower" integer NOT NULL,
	CONSTRAINT "wanjiedaoyou_cultivator_attribute_plans_cultivator_id_slot_pk" PRIMARY KEY("cultivator_id","slot"),
	CONSTRAINT "cultivator_attribute_plans_slot_positive" CHECK ("wanjiedaoyou_cultivator_attribute_plans"."slot" > 0),
	CONSTRAINT "cultivator_attribute_plans_points_nonnegative" CHECK (least("wanjiedaoyou_cultivator_attribute_plans"."vitality", "wanjiedaoyou_cultivator_attribute_plans"."strength", "wanjiedaoyou_cultivator_attribute_plans"."spirit", "wanjiedaoyou_cultivator_attribute_plans"."endurance", "wanjiedaoyou_cultivator_attribute_plans"."speed", "wanjiedaoyou_cultivator_attribute_plans"."willpower") >= 0)
);
--> statement-breakpoint
ALTER TABLE "wanjiedaoyou_cultivators" ADD COLUMN "active_attribute_plan_slot" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "wanjiedaoyou_cultivator_attribute_plans" ADD CONSTRAINT "wanjiedaoyou_cultivator_attribute_plans_cultivator_id_wanjiedaoyou_cultivators_id_fk" FOREIGN KEY ("cultivator_id") REFERENCES "public"."wanjiedaoyou_cultivators"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wanjiedaoyou_cultivators" ADD CONSTRAINT "cultivators_active_attribute_plan_slot_positive" CHECK ("wanjiedaoyou_cultivators"."active_attribute_plan_slot" > 0);