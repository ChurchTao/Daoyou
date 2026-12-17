import { EffectType, SkillTag } from '@daoyou/combat-core/enums';
import { prepareBattleDefinition } from '@daoyou/combat-core/definitions';
import type { StatusDef } from '@daoyou/combat-core/types';
import { DAO_RAGE_RESOURCE_ID } from '@daoyou/game-domain/equipment';
import type { SectSkillDefV6 } from '@daoyou/game-domain/combat';
import { formatContentPackErrors } from '@daoyou/game-domain/content-pack-errors';
import { z } from 'zod';
import { validateSectExpressions } from './authoring-expressions.js';
import { normalizeCombatAuthoring } from './combat-authoring.js';
import { combatResourceDefinition, configuredEffect } from './combat-effect-shapes.js';
import { sectCombatSkillShape } from './combat-skill-shape.js';
import { combatStatusShape } from './combat-status-shape.js';
import { compileSectSkill, SECT_SKILL_LEARNING } from './skill-learning.js';
import { validatePackStatuses, visitCombatRecords } from './status-references.js';

const id = z.string().min(1);
const positiveInteger = z.number().int().positive();

export const SECT_COMBAT_FORMAT_VERSION = 3;

export type NormalizedCombatPack = {
  $schema?: string;
  formatVersion: typeof SECT_COMBAT_FORMAT_VERSION;
  contentRevision: number;
  baseSkillIds: string[];
  skills: z.output<typeof sectCombatSkillShape>[];
  statuses: StatusDef[];
  resources?: z.output<typeof combatResourceDefinition>[];
};

export const normalizedCombatPackShape: z.ZodType<NormalizedCombatPack> = z.strictObject({
  $schema: id.optional(),
  formatVersion: z.literal(SECT_COMBAT_FORMAT_VERSION),
  contentRevision: positiveInteger,
  baseSkillIds: z.array(id).min(1),
  skills: z.array(sectCombatSkillShape).min(1),
  statuses: z.array(combatStatusShape).min(1),
  resources: z.array(combatResourceDefinition).optional(),
});

export function parseCombatPack(data: unknown, school: string, learning = SECT_SKILL_LEARNING): NormalizedCombatPack {
  const filename = `content/data/${school}-combat.json`;
  let normalized: unknown;
  try {
    normalized = normalizeCombatAuthoring(data, { effectShape: configuredEffect });
  } catch (error) {
    throw new Error(`${filename} · ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
  const result = normalizedCombatPackShape.superRefine((pack, ctx) => {
    const issue = (path: (string | number)[], message: string) => ctx.addIssue({ code: 'custom', path, message });
    const ids = new Set<string>();
    const barrierIds = new Set<string>();
    const queueIds = new Set<string>();
    const queuedResources = new Set<string>();
    const packResources = new Set(pack.resources?.map(resource => resource.id));
    visitCombatRecords(pack.skills, data => {
      if (data.type === EffectType.ApplyBarrier && typeof data.id === 'string') barrierIds.add(data.id);
    });
    for (const [key, entries] of [['skills', pack.skills], ['statuses', pack.statuses], ['resources', pack.resources ?? []]] as const) {
      entries.forEach((entry, index) => {
        if (ids.has(entry.id)) issue([key, index, 'id'], '重复 ID：' + entry.id);
        if (!entry.id.startsWith(school + '.')) issue([key, index, 'id'], 'ID 不属于当前宗门：' + entry.id);
        if ('school' in entry && entry.school !== undefined && entry.school !== school)
          issue([key, index, 'school'], '宗门与内容包不一致');
        ids.add(entry.id);
      });
    }
    const skillIds = new Set(pack.skills.map(skill => skill.id));
    pack.baseSkillIds.forEach((id, index, all) => {
      if (!skillIds.has(id) || all.indexOf(id) !== index)
        issue(['baseSkillIds', index], '基础技能引用不存在或重复：' + id);
    });
    pack.skills.forEach((skill, index) => {
      if (!Object.hasOwn(learning.skills, skill.id)) issue(['skills', index, 'id'], '缺少学习关系：' + skill.id);
      if (skill.equipmentRageDiscount && (skill.tags.includes(SkillTag.Passive) ||
        !skill.resourceCosts?.some(cost => cost.resourceId === DAO_RAGE_RESOURCE_ID)))
        issue(['skills', index, 'equipmentRageDiscount'], '道装战意折扣须用于具有战意费用的主动技能');
      if (!skill.tags.includes(SkillTag.Passive)) {
        if (skill.resourceQueues) issue(['skills', index, 'resourceQueues'], '队列须由被动持有');
        if (!skill.effects.length) issue(['skills', index, 'effects'], '技能缺少实际效果');
      }
      skill.resourceQueues?.forEach((queue, queueIndex) => {
        const location = ['skills', index, 'resourceQueues', queueIndex];
        if (queueIds.has(queue.id)) issue([...location, 'id'], '队列标识重复：' + queue.id);
        if (!queue.id.startsWith(school + '.')) issue([...location, 'id'], '队列不属于当前宗门：' + queue.id);
        queueIds.add(queue.id);
        queue.resourceIds.forEach((resourceId, i) => {
          if (!packResources.has(resourceId)) issue([...location, 'resourceIds', i], '队列资源未在内容包声明：' + resourceId);
          if (queuedResources.has(resourceId)) issue([...location, 'resourceIds', i], '队列资源重复：' + resourceId);
          queuedResources.add(resourceId);
        });
      });
      if (skill.barrierAlternativeCost &&
        !barrierIds.has(skill.barrierAlternativeCost) && !pack.statuses.some(status => status.id === skill.barrierAlternativeCost))
        issue(['skills', index, 'barrierAlternativeCost'], '护盾引用不存在：' + skill.barrierAlternativeCost);
    });
    pack.statuses.forEach((status, index) => {
      if ((status.kind === 'rest' || status.selfRestriction === 'rest') &&
          (status.kind !== 'rest' || status.selfRestriction !== 'rest' || status.dispellable !== false ||
            !status.immuneToSeal || status.defeatPolicy === 'removeOnDowned' || status.consumeOnSkippedAction || status.expireSameRound || status.untilBattleEnd))
        issue(['statuses', index], '休息须按完整回合计时、免疫封印、不可驱散且倒地保留');
      if (Boolean(status.onTick) !== Boolean(status.ticks))
        issue(['statuses', index, 'onTick'], '周期与周期效果必须同时定义');
      const barrierId = status.physicalGuard?.barrierId;
      if (barrierId && !barrierIds.has(barrierId))
        issue(['statuses', index, 'physicalGuard', 'barrierId'], '护盾引用不存在：' + barrierId);
    });
    pack.resources?.forEach((resource, index) => {
      if (resource.current > resource.max) issue(['resources', index, 'current'], '初始值超过上限');
    });
    const statusIds = new Set(pack.statuses.map(status => status.id));
    validatePackStatuses(pack, school, statusIds, issue, new Set(pack.statuses.map(status => status.kind)));
    validateSectExpressions(normalizedCombatPackShape, pack, issue, learning, statusIds, school);
  }).safeParse(normalized);
  if (!result.success)
    throw new Error(formatContentPackErrors(filename, normalized, result.error.issues));
  // Validation is structural. Retain author key order in the compiled replay definition.
  return normalized as NormalizedCombatPack;
}

export function compileCombatPack(pack: NormalizedCombatPack, learning = SECT_SKILL_LEARNING) {
  const skills = pack.skills.map(({ equipmentRageDiscount, ...definition }) => compileSectSkill(
    definition, definition.tags.includes(SkillTag.Passive) ? 'passive' : 'active', learning, equipmentRageDiscount,
  ));
  const byId = new Map(skills.map(skill => [skill.definition.id, skill]));
  const skill = (id: string): SectSkillDefV6 => {
    const definition = byId.get(id);
    if (!definition) throw new Error('技能引用不存在：' + id);
    return definition;
  };
  return {
    skills,
    skill,
    baseSkills: pack.baseSkillIds.map(skill),
    statuses: pack.statuses.map(prepareBattleDefinition),
    resources: pack.resources ?? [],
  };
}
