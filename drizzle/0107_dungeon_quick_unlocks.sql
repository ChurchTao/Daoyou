CREATE TABLE "wanjiedaoyou_dungeon_quick_unlocks" (
	"cultivator_id" uuid NOT NULL,
	"map_node_id" varchar(100) NOT NULL,
	"mode" text NOT NULL,
	"clues" integer NOT NULL,
	"battles" integer NOT NULL,
	CONSTRAINT "wanjiedaoyou_dungeon_quick_unlocks_cultivator_id_map_node_id_mode_pk" PRIMARY KEY("cultivator_id","map_node_id","mode")
);
--> statement-breakpoint
ALTER TABLE "wanjiedaoyou_dungeon_quick_unlocks" ADD CONSTRAINT "wanjiedaoyou_dungeon_quick_unlocks_cultivator_id_wanjiedaoyou_cultivators_id_fk" FOREIGN KEY ("cultivator_id") REFERENCES "public"."wanjiedaoyou_cultivators"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
-- Only settled runs carry both an authoritative node ID and the reward ledger.
WITH graded AS (
  SELECT cultivator_id, map_node_id, ended_at, id, run_state,
    CASE WHEN run_state ? 'exorcism' THEN 'exorcism' ELSE 'mystery' END AS mode
  FROM wanjiedaoyou_dungeon_runs
  WHERE status = 'FINISHED' AND ended_at IS NOT NULL
    AND run_state #>> '{settlement,settlement,reward_tier}' = 'S'
    AND (run_state ? 'exorcism' OR run_state ? 'mystery')
)
INSERT INTO wanjiedaoyou_dungeon_quick_unlocks (cultivator_id, map_node_id, mode, clues, battles)
SELECT DISTINCT ON (cultivator_id, map_node_id, mode) cultivator_id, map_node_id, mode,
  jsonb_array_length(jsonb_path_query_array(run_state, '$.v6Rewards[*] ? (@.key starts with "clue:")')),
  jsonb_array_length(jsonb_path_query_array(run_state, '$.v6Rewards[*] ? (@.key starts with "battle:")'))
FROM graded
ORDER BY cultivator_id, map_node_id, mode, ended_at, id;
