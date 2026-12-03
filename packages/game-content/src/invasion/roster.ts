import {
  enemyRosterSchema,
  type EnemyCatalog,
} from '@daoyou/game-domain/combat/enemies';
import { z } from 'zod';
import raw from './data/roster.v3.json' with { type: 'json' };

const wave = z.number().int().positive();
const multiplier = z.number().positive().max(100);
const scale = z.strictObject({
  wave,
  hp: multiplier,
  attack: multiplier,
  speed: multiplier,
  defense: multiplier,
});
const schema = z.strictObject({
  growth: z.array(scale).min(2),
  stages: z.array(enemyRosterSchema.safeExtend({ fromWave: wave })).min(1),
});

export function loadInvasionRoster(catalog: EnemyCatalog) {
  const roster = schema.parse(raw);
  if (roster.growth[0].wave !== 1 || roster.stages[0].fromWave !== 1)
    throw new Error('古魔成长与编队必须从首波开始');
  for (const [index, point] of roster.growth.entries()) {
    const previous = roster.growth[index - 1];
    if (
      previous &&
      (point.wave <= previous.wave ||
        point.hp < previous.hp ||
        point.attack < previous.attack ||
        point.speed < previous.speed ||
        point.defense < previous.defense)
    )
      throw new Error(`古魔波次成长锚点逆序：${point.wave}`);
  }
  for (const [index, stage] of roster.stages.entries()) {
    if (index && stage.fromWave <= roster.stages[index - 1].fromWave)
      throw new Error(`古魔编队阶段逆序：${stage.fromWave}`);
    for (const group of stage.groups) {
      if (!Object.hasOwn(catalog.ranks ?? {}, group.rank))
        throw new Error(`古魔编队身份不存在：${group.rank}`);
      for (const { id } of group.pool) {
        const template = catalog.templates.find((entry) => entry.id === id);
        if (!template) throw new Error(`古魔编队模板不存在：${id}`);
        if (
          template.variants?.length &&
          !template.variants.some(
            (variant) =>
              (!variant.ranks || variant.ranks.includes(group.rank)) &&
              (stage.variantWeights?.[variant.grade ?? 0] ?? 1) > 0,
          )
        )
          throw new Error(
            `古魔第 ${stage.fromWave} 波没有可用变体：${group.rank}/${id}`,
          );
      }
    }
  }
  return roster;
}
