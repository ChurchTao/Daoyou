CREATE TABLE "wanjiedaoyou_cultivator_avatar_likes" (
	"avatar_id" uuid NOT NULL,
	"voter_user_id" uuid NOT NULL,
	CONSTRAINT "wanjiedaoyou_cultivator_avatar_likes_avatar_id_voter_user_id_pk" PRIMARY KEY("avatar_id","voter_user_id")
);
--> statement-breakpoint
ALTER TABLE "wanjiedaoyou_cultivator_avatars" ADD COLUMN "like_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "wanjiedaoyou_cultivator_avatar_likes" ADD CONSTRAINT "wanjiedaoyou_cultivator_avatar_likes_avatar_id_wanjiedaoyou_cultivator_avatars_id_fk" FOREIGN KEY ("avatar_id") REFERENCES "public"."wanjiedaoyou_cultivator_avatars"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cultivator_avatar_likes_voter_idx" ON "wanjiedaoyou_cultivator_avatar_likes" USING btree ("voter_user_id","avatar_id");--> statement-breakpoint
CREATE INDEX "cultivator_avatars_rank_idx" ON "wanjiedaoyou_cultivator_avatars" USING btree ("like_count" DESC NULLS LAST,"created_at","id") WHERE "wanjiedaoyou_cultivator_avatars"."status" = 'ready' and "wanjiedaoyou_cultivator_avatars"."like_count" > 0;--> statement-breakpoint
ALTER TABLE "wanjiedaoyou_cultivator_avatars" ADD CONSTRAINT "cultivator_avatars_like_count_valid" CHECK ("wanjiedaoyou_cultivator_avatars"."like_count" >= 0);