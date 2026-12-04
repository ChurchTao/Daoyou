CREATE TABLE "wanjiedaoyou_cultivator_formations" (
	"cultivator_id" uuid NOT NULL,
	"formation_id" text NOT NULL,
	CONSTRAINT "wanjiedaoyou_cultivator_formations_cultivator_id_formation_id_pk" PRIMARY KEY("cultivator_id","formation_id")
);
--> statement-breakpoint
ALTER TABLE "wanjiedaoyou_invasion_runs" ADD COLUMN "player_formation" jsonb;--> statement-breakpoint
ALTER TABLE "wanjiedaoyou_parties" ADD COLUMN "formation" jsonb;--> statement-breakpoint
ALTER TABLE "wanjiedaoyou_cultivator_formations" ADD CONSTRAINT "wanjiedaoyou_cultivator_formations_cultivator_id_wanjiedaoyou_cultivators_id_fk" FOREIGN KEY ("cultivator_id") REFERENCES "public"."wanjiedaoyou_cultivators"("id") ON DELETE cascade ON UPDATE no action;