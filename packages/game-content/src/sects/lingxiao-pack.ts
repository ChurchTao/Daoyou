import { combatStatusShape } from './combat-status-shape.js';
import { countsAsAttack, configuredEffect } from './combat-effect-shapes.js';
import { ATTR_NAMES } from '@daoyou/combat-core/constants';
import { EffectType, SkillTag, StatusCategory, StatusTick, TargetMode, TargetSide, TickKind } from '@daoyou/combat-core/enums';
import type { SkillDef, StatusDef } from '@daoyou/combat-core/types';
import type { SectSkillDefV6 } from '@daoyou/game-domain/combat';
import { formatContentPackErrors } from '@daoyou/game-domain/content-pack-errors';
import { z } from 'zod';
import { validateSectExpressions } from './authoring-expressions.js';
import raw from './data/lingxiao-combat.json' with { type: 'json' };
import { lxEffect, lxExpr, lxId, lxNumber, lxRage, lxText } from './lingxiao-shapes.js';
import { sectSkillLearning } from './skill-learning.js';

const ratio = lxNumber.max(1);
export const LingxiaoCombatPackShape = z.strictObject({
  $schema: z.string().optional(),
  formatVersion: z.literal(1),
  contentRevision: z.number().int().positive(),
  baseSkillIds: z.array(lxId).min(7),
  skills: z.array(z.strictObject({
    id: lxId, name: lxText, school: z.literal('lingxiao'), description: lxText,
    recoveryStatusId: lxId.optional(),
    costMp: lxExpr.optional(), requireHpRatio: ratio.optional(),
    randomHpCost: z.strictObject({
      minPercent: lxNumber.int().max(100), maxPercent: lxNumber.int().max(100),
      basis: z.enum(['current', 'max']),
    }).optional(),
    requirement: lxExpr.optional(), failWithoutFallback: z.boolean().optional(),
    resourceCosts: z.array(z.strictObject({ resourceId: lxRage, amount: lxExpr })).optional(),
    ignoreProtection: z.boolean().optional(), excludeKillFollowUp: z.boolean().optional(),
    countsAsAttack,
    tags: z.array(z.enum(SkillTag)).min(1),
    targeting: z.strictObject({ side: z.enum(TargetSide), mode: z.enum(TargetMode).optional(), count: lxExpr.optional() }),
    effects: z.array(z.union([lxEffect, configuredEffect])).min(1),
  })).min(7),
  statuses: z.array(z.union([z.strictObject({
    id: lxId, name: lxText, description: lxText, kind: lxId, category: z.enum(StatusCategory),
    attrMods: z.partialRecord(z.enum(ATTR_NAMES), lxExpr).optional(),
    speedMod: lxExpr.optional(), healTaken: ratio.optional(), priority: lxExpr.optional(),
    persistWhenDowned: z.boolean().optional(), keepLongestDuration: z.boolean().optional(),
    selfRestriction: z.literal('rest').optional(), extendable: z.boolean().optional(),
    immuneToSeal: z.boolean().optional(), dispellable: z.boolean().optional(), expireSameRound: z.boolean().optional(),
    physicalGuard: z.strictObject({ barrierId: lxId.optional(), chance: ratio, slowerChance: ratio.optional() }).optional(),
    physicalKillFollowUp: ratio.optional(),
    ticks: z.enum(StatusTick).optional(),
    onTick: z.strictObject({ type: z.literal(TickKind.Dot), hpPower: lxExpr }).optional(),
  }), combatStatusShape.extend({ id: lxId, kind: lxId })])).min(1),
});

export function loadLingxiaoCombatPack(data: unknown) {
  const result = LingxiaoCombatPackShape.superRefine((pack, ctx) => {
    const issue = (path: (string | number)[], message: string) => ctx.addIssue({ code: 'custom', path, message });
    const ids = new Set<string>();
    for (const [key, entries] of [['skills', pack.skills], ['statuses', pack.statuses]] as const)
      entries.forEach((entry, i) => {
        if (ids.has(entry.id)) issue([key, i, 'id'], '重复 ID：' + entry.id);
        ids.add(entry.id);
      });
    pack.baseSkillIds.forEach((id, i, ids) => {
      if (!pack.skills.some(s => s.id === id) || ids.indexOf(id) !== i)
        issue(['baseSkillIds', i], '引用不存在或重复：' + id);
    });
    const statusIds = new Set(pack.statuses.map(status => status.id));
    const barriers = new Set(pack.skills.flatMap(skill => skill.effects.flatMap(effect =>
      effect.type === EffectType.ApplyBarrier ? [effect.id] : [])));
    pack.statuses.forEach((status, i) => {
      const barrierId = 'physicalGuard' in status ? status.physicalGuard?.barrierId : undefined;
      if (barrierId && !barriers.has(barrierId)) issue(['statuses', i, 'physicalGuard', 'barrierId'], '护盾不存在：' + barrierId);
    });
    pack.skills.forEach((skill, i) => {
      try { sectSkillLearning(skill.id); } catch { issue(['skills', i, 'id'], '缺少学习关系'); }
      const { randomHpCost: cost } = skill;
      if (cost && cost.minPercent > cost.maxPercent) issue(['skills', i, 'randomHpCost'], '费用区间倒置');
      if (skill.recoveryStatusId && !statusIds.has(skill.recoveryStatusId)) issue(['skills', i, 'recoveryStatusId'], '剑息状态引用不存在');
      skill.effects.forEach((effect, j) => {
        const statusId = effect.type === EffectType.ApplyStatus ? effect.statusId
          : effect.type === EffectType.ApplyBarrier && 'breakStatus' in effect ? effect.breakStatus?.id : undefined;
        if (statusId && !statusIds.has(statusId)) issue(['skills', i, 'effects', j], '状态引用不存在：' + statusId);
      });
    });
    validateSectExpressions(pack, issue);
  }).safeParse(data);
  if (!result.success) throw new Error(formatContentPackErrors('content/data/lingxiao-combat.json', data, result.error.issues));
  return result.data;
}

export function compileLingxiaoCombatPack(pack: ReturnType<typeof loadLingxiaoCombatPack>) {
  const skills: SectSkillDefV6[] = pack.skills.map(definition => ({
    ...sectSkillLearning(definition.id), kind: 'active', definition: definition satisfies SkillDef,
  }));
  return {
    baseSkills: pack.baseSkillIds.map(id => skills.find(skill => skill.definition.id === id)!),
    statuses: pack.statuses satisfies StatusDef[],
  };
}
export const LINGXIAO_COMBAT = compileLingxiaoCombatPack(loadLingxiaoCombatPack(raw));
