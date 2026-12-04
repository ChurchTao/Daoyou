DROP TABLE "public"."wanjiedaoyou_bet_battles", "public"."wanjiedaoyou_battle_records_v3" RESTRICT;--> statement-breakpoint
DROP TABLE "public"."wanjiedaoyou_battle_replay_archives" RESTRICT;--> statement-breakpoint
DROP TABLE "public"."wanjiedaoyou_tower_enemy_floors" RESTRICT;--> statement-breakpoint
DROP TABLE "public"."wanjiedaoyou_admin_message_templates" RESTRICT;--> statement-breakpoint
DROP TABLE IF EXISTS "public"."wanjiedaoyou_alchemy_formula_v3_backup" RESTRICT;--> statement-breakpoint
ALTER TABLE "wanjiedaoyou_sect_task_records" ADD COLUMN "details_expired" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX "combat_replay_unshared_retention_idx" ON "wanjiedaoyou_combat_replay_archives" USING btree ("finished_at","battle_id") WHERE "wanjiedaoyou_combat_replay_archives"."replay" IS NOT NULL AND "wanjiedaoyou_combat_replay_archives"."share_code" IS NULL;--> statement-breakpoint
CREATE INDEX "sect_task_history_retention_idx" ON "wanjiedaoyou_sect_task_records" USING btree ("updated_at","id") WHERE NOT "wanjiedaoyou_sect_task_records"."details_expired" AND "wanjiedaoyou_sect_task_records"."kind" IN ('daily', 'weekly')
        AND ("wanjiedaoyou_sect_task_records"."status" = 'abandoned' OR ("wanjiedaoyou_sect_task_records"."status" = 'completed' AND "wanjiedaoyou_sect_task_records"."claimed_at" IS NOT NULL));
