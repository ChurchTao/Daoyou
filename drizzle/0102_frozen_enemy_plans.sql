-- Preserve enrollment identity, unit stats and all previously granted progress.
-- v3 presets were a single mine beast (attack) or elder (spirit flame).
WITH targets AS (
  SELECT id, task_id, payload #> '{executorData,battleTarget}' AS target
  FROM wanjiedaoyou_sect_task_records
  WHERE payload #>> '{executorData,battleTarget,opponent,version}' = 'sect-v6-opponent-v3'
), opponents AS (
  SELECT id, task_id, target, target->'opponent' AS opponent,
         target #>> '{opponent,units,0,id}' AS unit_id
  FROM targets
), frozen AS (
  SELECT id, opponent || jsonb_build_object(
    'version', 'sect-v6-opponent-v4',
    'enemyPlans', CASE WHEN target->>'kind' = 'cultivator' THEN '{}'::jsonb ELSE
      jsonb_build_object(unit_id, jsonb_build_object(
        'version', 1, 'bindings', '{}'::jsonb, 'actions',
        CASE WHEN task_id = 'elder_trial' THEN
          '[{"skill":"beast.spirit-flame","priority":1,"target":{"side":"enemy","count":1}}]'::jsonb
        ELSE '[]'::jsonb END ||
          '[{"priority":0,"target":{"side":"enemy"}}]'::jsonb)) END,
    'enemySources', CASE WHEN target->>'kind' = 'cultivator' THEN '{}'::jsonb ELSE
      jsonb_build_object(unit_id, jsonb_build_object(
        'kind', 'character', 'id', task_id, 'presetId', task_id, 'revision', target->>'contentVersion')) END
  ) AS opponent
  FROM opponents
)
UPDATE wanjiedaoyou_sect_task_records AS r
SET payload = jsonb_set(r.payload, '{executorData,battleTarget,opponent}', frozen.opponent)
FROM frozen WHERE r.id = frozen.id;
