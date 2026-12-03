import type { EnemyCatalog } from '@daoyou/game-domain/combat/enemies';
import { enemyTacticsSchema } from '@daoyou/game-domain/combat/enemies';
import { z } from 'zod';
import { validateEnemyTactics } from '../combat/enemies/catalog.js';
import raw from './data/formations.json' with { type: 'json' };

const ref = z.string().min(1);
const pair = z.tuple([ref, ref]);
const wave = z.strictObject({
  main: ref,
  feature: z.strictObject({
    kit: ref.optional(),
    traits: z.array(ref).min(1).optional(),
    hp: z.number().positive().optional(),
  }),
  guards: pair,
  elites: pair,
});

const schema = z.strictObject({
  groups: z.tuple([
    z.tuple([wave, wave, wave]),
    z.tuple([wave, wave, wave]),
    z.tuple([wave, wave, wave]),
  ]),
  tactics: z
    .array(
      z.strictObject({
        fromWave: z.number().int().min(1),
        adjust: enemyTacticsSchema,
      }),
    )
    .min(1),
  leaderTactics: enemyTacticsSchema,
});

export function loadInvasionFormations(catalog: EnemyCatalog) {
  const data = schema.parse(raw);
  for (const [group, waves] of data.groups.entries()) {
    for (const [index, entry] of waves.entries()) {
      const path = `古魔编排 ${group + 1}.${index + 1}`;
      for (const id of [entry.main, ...entry.guards, ...entry.elites]) {
        if (!catalog.templates.some((template) => template.id === id)) {
          throw new Error(`${path} 未知怪物模板 ${id}`);
        }
      }
      if (
        entry.feature.kit &&
        !catalog.kits.some(({ id }) => id === entry.feature.kit)
      ) {
        throw new Error(`${path} 未知特色技能包 ${entry.feature.kit}`);
      }
      for (const id of entry.feature.traits ?? []) {
        if (!Object.hasOwn(catalog.statTraits ?? {}, id)) {
          throw new Error(`${path} 未知面板特色 ${id}`);
        }
      }
    }
  }
  for (const [index, stage] of data.tactics.entries()) {
    const previous = data.tactics[index - 1]?.fromWave ?? 0;
    if (stage.fromWave <= previous)
      throw new Error('古魔战术阶段必须按波次升序排列');
    validateEnemyTactics(
      catalog,
      stage.adjust,
      `古魔战术第 ${stage.fromWave} 波`,
    );
  }
  validateEnemyTactics(catalog, data.leaderTactics, '古魔主怪战术');
  return data;
}
