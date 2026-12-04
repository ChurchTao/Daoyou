import {
  enemyPackSchema,
  enemyRosterSchema,
  type EnemyCatalog,
} from '@daoyou/game-domain/combat/enemies';
import { z } from 'zod';

const wave = z.number().int().positive();
const multiplier = z.number().positive().max(100);
const scales = z.strictObject({
  hp: multiplier,
  attack: multiplier,
  speed: multiplier,
  defense: multiplier,
});
const rankGrowth = scales.extend({ wave, defense: multiplier.default(1) });
const schema = z.strictObject({
  addKits: z
    .array(enemyPackSchema.shape.kits.element.shape.id)
    .max(24)
    .optional(),
  actionTagNames: z
    .record(
      enemyPackSchema.shape.kits.element.shape.id,
      z.string().trim().min(1).max(80),
    )
    .optional(),
  growth: z.array(scales.extend({ wave })).min(2),
  rankGrowth: z
    .record(
      enemyPackSchema.shape.kits.element.shape.id,
      z.array(rankGrowth).min(2),
    )
    .optional(),
  tailGrowth: scales.extend({ interval: wave }).optional(),
  stages: z.array(enemyRosterSchema.safeExtend({ fromWave: wave })).min(1),
});

export function loadInvasionRoster(catalog: EnemyCatalog, raw: unknown) {
  const roster = schema.parse(raw);
  if (roster.growth[0].wave !== 1 || roster.stages[0].fromWave !== 1)
    throw new Error('古魔成长与编队必须从首波开始');
  for (const id of roster.addKits ?? [])
    if (!catalog.kits.some((kit) => kit.id === id))
      throw new Error(`古魔全阵技能包不存在：${id}`);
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
  for (const [rank, points] of Object.entries(roster.rankGrowth ?? {})) {
    if (!Object.hasOwn(catalog.ranks ?? {}, rank))
      throw new Error(`古魔身份成长不存在：${rank}`);
    if (
      points[0].wave !== 1 ||
      points.some(
        (point, index) => index > 0 && point.wave <= points[index - 1].wave,
      )
    )
      throw new Error(`古魔身份成长必须从首波开始并按波次升序：${rank}`);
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
