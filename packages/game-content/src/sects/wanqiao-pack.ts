import { combatStatusShape } from './combat-status-shape.js';
import { z } from 'zod';
import { formatContentPackErrors } from '@daoyou/game-domain/content-pack-errors';
import { FormulaFamily, SkillTag } from '@daoyou/combat-core/enums';
import type { SkillDef, SkillEffect, StatusDef } from '@daoyou/combat-core/types';
import type { SectSkillDefV6 } from '@daoyou/game-domain/combat';
import { validateSectExpressions } from './authoring-expressions.js';
import { countsAsAttack, configuredEffect, configuredHook, expressionMap, resourceGainReaction, spellDamage } from './combat-effect-shapes.js';
import { SECT_SKILL_LEARNING, sectSkillLearning } from './skill-learning.js';
import { wqExpr, wqId, wqStatus, wqTargeting } from './wanqiao-shapes.js';
import raw from './data/wanqiao-combat.json' with { type: 'json' };
import rawPaths from './data/wanqiao-paths.json' with { type: 'json' };

const cost = z.union([z.number().finite().nonnegative(), z.string().min(1).max(2000)]);
const statuses: z.ZodType<StatusDef[]> = z.array(z.union([wqStatus, combatStatusShape.extend({ id: wqId, kind: wqId })])).min(1);
export const WanqiaoCombatPackShape = z.strictObject({
  $schema: z.string().optional(), formatVersion: z.literal(1), contentRevision: z.number().int().positive(),
  baseSkillIds: z.array(wqId).min(1),
  strikeFlow: z.strictObject({
    snapshots: expressionMap, memberSnapshots: expressionMap.optional(),
    profile: spellDamage.pick({ magicAttackAdd: true, critChanceAdd: true, resultPercent: true, resultFactor: true, finalDamageAdd: true }),
    beforeEffects: z.array(configuredEffect), afterStrike: z.array(configuredEffect), afterAttempt: z.array(configuredEffect),
  }),
  resources: z.array(z.strictObject({ id: wqId, name: z.string().min(1), current: z.number().int().nonnegative(), max: z.number().int().positive() })).length(1),
  skills: z.array(z.strictObject({
    id: wqId, name: z.string().min(1), school: z.literal('wanqiao'), description: z.string().min(1),
    countsAsAttack, tags: z.array(z.enum(SkillTag)).min(1), targeting: wqTargeting, effects: z.array(configuredEffect),
    strikeInputs: expressionMap.optional(),
    resourceGainReactions: z.array(resourceGainReaction).min(1).optional(),
    hooks: z.array(configuredHook).min(1).optional(),
    requirement: wqExpr.optional(), requirementReason: z.enum(['wanqiao-gathered', 'wanqiao-not-gathered']).optional(),
    costMp: cost.optional(), costHp: cost.optional(), requireFullHpCost: z.literal(true).optional(),
    resourceCosts: z.array(z.strictObject({ resourceId: z.string().min(1), amount: cost })).optional(),
    formula: z.enum(FormulaFamily).optional(),
    failWithoutFallback: z.literal(true).optional(),
  })).min(1),
  statuses,
});

type WanqiaoCombatPack = z.infer<typeof WanqiaoCombatPackShape>;

function compileWanqiaoEffects(skill: WanqiaoCombatPack['skills'][number], flow: WanqiaoCombatPack['strikeFlow']): SkillEffect[] {
  const attack = skill.effects[0];
  if (!skill.strikeInputs || attack?.type !== 'spellHit') return skill.effects;
  return [{
    type: 'withTargets',
    select: { side: 'enemy', mode: 'all' },
    snapshots: { ...flow.snapshots, ...skill.strikeInputs },
    memberSnapshots: flow.memberSnapshots,
    beforeEffects: [...flow.beforeEffects, {
      ...flow.profile,
      ...attack,
      afterStrike: [...attack.afterStrike ?? [], ...flow.afterStrike],
      afterAttempt: [...attack.afterAttempt ?? [], ...flow.afterAttempt],
    }, ...skill.effects.slice(1)],
    effects: [],
  }];
}

export function validateWanqiaoReferences(data: unknown, ids: Set<string>, issue: (path: (string | number)[], message: string) => void, path: (string | number)[] = []): void {
  if (typeof data === 'string') {
    for (const match of data.matchAll(/\b(?:known|knownSkillLevel)\.(wanqiao\.(?:skill|passive)\.[a-z0-9_.]+)/g)) {
      if (!ids.has(match[1])) issue(path, '引用不存在：' + match[1]);
    }
    return;
  }
  if (Array.isArray(data)) { data.forEach((value, i) => validateWanqiaoReferences(value, ids, issue, [...path, i])); return; }
  if (!data || typeof data !== 'object') return;
  for (const [key, value] of Object.entries(data)) {
    const refs = ['skillId', 'statusId', 'resourceId'].includes(key) ? [value] : ['skillIds', 'statusIds', 'dotStatusIds', 'resources', 'foundationPassives', 'grantSkills', 'passives', 'revokeSkillIds'].includes(key) && Array.isArray(value) ? value : [];
    for (const ref of refs) if (typeof ref === 'string' && ref.startsWith('wanqiao.') && !ids.has(ref)) issue([...path, key], '引用不存在：' + ref);
    validateWanqiaoReferences(value, ids, issue, [...path, key]);
  }
}

export function loadWanqiaoCombatPack(data: unknown) {
  const result = WanqiaoCombatPackShape.superRefine((pack, ctx) => {
    const issue = (path: (string | number)[], message: string) => ctx.addIssue({ code: 'custom', path, message });
    const entries = [...pack.skills, ...pack.statuses, ...pack.resources];
    const ids = new Set(entries.map(entry => entry.id));
    if (ids.size !== entries.length) issue([], '重复 ID');
    if (new Set(pack.baseSkillIds).size !== pack.baseSkillIds.length) issue(['baseSkillIds'], '重复技能引用');
    for (const id of pack.baseSkillIds) if (!pack.skills.some(skill => skill.id === id)) issue(['baseSkillIds'], '技能引用不存在：' + id);
    for (const resource of pack.resources) if (resource.current > resource.max) issue(['resources', resource.id], '初始资源超过上限');
    for (const skill of pack.skills) {
      try { sectSkillLearning(skill.id); } catch { issue(['skills', skill.id], '缺少技能学习关系'); }
      if (!skill.effects.length && !skill.tags.includes(SkillTag.Passive)) issue(['skills', skill.id], '技能缺少实际效果');
      if (skill.strikeInputs && skill.effects[0]?.type !== 'spellHit') issue(['skills', skill.id, 'strikeInputs'], '打击流程须以法术段开场');
    }
    validateWanqiaoReferences(pack, new Set([...ids, ...rawPaths.passives.map(passive => passive.id)]), issue);
    validateSectExpressions({ statuses: pack.statuses, skills: pack.skills.map(skill => ({
      ...skill, strikeInputs: undefined, effects: compileWanqiaoEffects(skill, pack.strikeFlow),
    })) }, issue, SECT_SKILL_LEARNING, new Set(pack.statuses.flatMap(status => [status.id, status.kind])));
  }).safeParse(data);
  if (!result.success) throw new Error(formatContentPackErrors('content/data/wanqiao-combat.json', data, result.error.issues));
  return result.data;
}

export function compileWanqiaoCombatPack(pack: ReturnType<typeof loadWanqiaoCombatPack>) {
  const skills: SectSkillDefV6[] = pack.skills.map(({ strikeInputs, ...definition }) => {
    const kind = definition.tags.includes(SkillTag.Passive) ? 'passive' : 'active';
    return {
      ...sectSkillLearning(definition.id),
      kind,
      definition: {
        ...definition,
        effects: strikeInputs ? compileWanqiaoEffects({ ...definition, strikeInputs }, pack.strikeFlow) : definition.effects,
        ...(kind === 'active' ? { requireCurrentCosts: true } : {}),
      } satisfies SkillDef,
    };
  });
  const skill = (id: string): SectSkillDefV6 => {
    const found = skills.find(entry => entry.definition.id === id);
    if (!found) throw new Error('wanqiao-combat: 技能引用不存在：' + id);
    return found;
  };
  return { skills, baseSkills: pack.baseSkillIds.map(skill), skill, resources: pack.resources, statuses: pack.statuses satisfies StatusDef[] };
}

export const WANQIAO_COMBAT = compileWanqiaoCombatPack(loadWanqiaoCombatPack(raw));
