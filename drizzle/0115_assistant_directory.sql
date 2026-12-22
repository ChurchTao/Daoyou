CREATE TABLE "wanjiedaoyou_assistant_books" (
	"cultivator_id" uuid PRIMARY KEY NOT NULL,
	"book" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wanjiedaoyou_assistant_unlocks" (
	"cultivator_id" uuid NOT NULL,
	"assistant_id" text NOT NULL,
	"source" text NOT NULL,
	"price" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wanjiedaoyou_assistant_unlocks_cultivator_id_assistant_id_pk" PRIMARY KEY("cultivator_id","assistant_id"),
	CONSTRAINT "assistant_price_nonnegative" CHECK ("wanjiedaoyou_assistant_unlocks"."price" >= 0)
);
--> statement-breakpoint
CREATE TABLE "wanjiedaoyou_assistant_weeks" (
	"week" date PRIMARY KEY NOT NULL,
	"revision" text NOT NULL,
	"ids" jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "wanjiedaoyou_assistant_books" ADD CONSTRAINT "wanjiedaoyou_assistant_books_cultivator_id_wanjiedaoyou_cultivators_id_fk" FOREIGN KEY ("cultivator_id") REFERENCES "public"."wanjiedaoyou_cultivators"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wanjiedaoyou_assistant_unlocks" ADD CONSTRAINT "wanjiedaoyou_assistant_unlocks_cultivator_id_wanjiedaoyou_cultivators_id_fk" FOREIGN KEY ("cultivator_id") REFERENCES "public"."wanjiedaoyou_cultivators"("id") ON DELETE cascade ON UPDATE no action;