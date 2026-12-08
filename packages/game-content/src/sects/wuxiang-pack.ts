import { formatContentPackErrors } from '@daoyou/game-domain/content-pack-errors';
import { z } from 'zod';
import { DamageKind, DamageOrigin, FormulaFamily, SkillTag } from '@daoyou/combat-core/enums';
import { type CombatModifier, type SkillDef, type StatusDef } from '@daoyou/combat-core/types';
import { validateSectExpressions } from './authoring-expressions.js';
import raw from './data/wuxiang-combat.json' with { type: 'json' };
import { sectSkillLearning } from './skill-learning.js';
import type { SectSkillDefV6 } from '@daoyou/game-domain/combat';
import {
  wxEffect,
  wxExpr,
  wxId,
  wxStatus,
  wxTargeting,
} from './wuxiang-shapes.js';

export const WuxiangCombatPackShape = z.strictObject({
  $schema: z.string().optional(),
  formatVersion: z.literal(1),
  contentRevision: z.number().int().positive(),
  baseSkillIds: z.array(wxId).min(1),
  skills: z
    .array(
      z.strictObject({
        id: wxId,
        name: z.string().min(1),
        school: z.literal('wuxiang'),
        description: z.string().min(1),
        costMp: wxExpr.optional(),
        requirement: wxExpr.optional(),
        resourceCosts: z
          .array(
            z.strictObject({ resourceId: z.string().min(1), amount: wxExpr }),
          )
          .optional(),
        cooldownRounds: z.number().int().positive().optional(),
        initialCooldownRounds: z.number().int().nonnegative().optional(),
        tags: z.array(z.enum(SkillTag)).min(1),
        formula: z.enum(FormulaFamily).optional(),
        targeting: wxTargeting,
        preparation: z.strictObject({ effects: z.array(wxEffect), targetCount: wxExpr }).optional(),
        effects: z.array(wxEffect),
        successEffects: z.array(wxEffect).optional(),
      }),
    )
    .min(1),
  statuses: z.array(wxStatus).min(1),
  resources: z
    .array(
      z.strictObject({
        id: wxId,
        name: z.string().min(1),
        current: z.number().int().nonnegative(),
        max: z.number().int().positive(),
      }),
    )
    .min(1),
});
export function loadWuxiangCombatPack(data: unknown) {
  const result = WuxiangCombatPackShape.superRefine((pack, ctx) => {
    const issue = (path: (string | number)[], message: string) =>
      ctx.addIssue({ code: 'custom', path, message });
    const all = [...pack.skills, ...pack.statuses, ...pack.resources].map(
      (x) => x.id,
    );
    if (new Set(all).size !== all.length) issue([], '重复 ID');
    for (const id of pack.baseSkillIds)
      if (!pack.skills.some((s) => s.id === id))
        issue(['baseSkillIds'], '技能引用不存在：' + id);
    if (new Set(pack.baseSkillIds).size !== pack.baseSkillIds.length)
      issue(['baseSkillIds'], '重复技能引用');
    for (const r of pack.resources)
      if (r.current > r.max) issue(['resources', r.id], '初始值超过上限');
    for (const skill of pack.skills) {
      try {
        sectSkillLearning(skill.id);
      } catch {
        issue(['skills', skill.id], '缺少学习关系');
      }
    }
    validateWuxiangReferences(pack, new Set(all), issue);
    validateSectExpressions(pack, issue);
  }).safeParse(data);
  if (!result.success)
    throw new Error(
      formatContentPackErrors(
        'content/data/wuxiang-combat.json',
        data,
        result.error.issues,
      ),
    );
  return result.data;
}
export function validateWuxiangReferences(
  data: unknown,
  ids: Set<string>,
  issue: (path: (string | number)[], message: string) => void,
  path: (string | number)[] = [],
) {
  if (Array.isArray(data)) {
    data.forEach((v, i) =>
      validateWuxiangReferences(v, ids, issue, [...path, i]),
    );
    return;
  }
  if (!data || typeof data !== 'object') return;
  for (const [key, value] of Object.entries(data)) {
    const refs = ['statusId', 'skillId', 'resourceId'].includes(key)
      ? [value]
      : [
            'statusIds',
            'requireStatusIds',
            'requireAbsentStatusIds',
            'grantSkills',
            'foundationPassives',
            'resources',
            'passives',
          ].includes(key) &&
          Array.isArray(value) &&
          value.every((v) => typeof v === 'string')
        ? value
        : [];
    for (const ref of refs)
      if (
        typeof ref === 'string' &&
        ref.startsWith('wuxiang.') &&
        !ids.has(ref)
      )
        issue([...path, key], '引用不存在：' + ref);
    validateWuxiangReferences(value, ids, issue, [...path, key]);
  }
}
const spells = ['pierce', 'strike', 'stars', 'burn', 'overload'].map(id => 'wuxiang.skill.' + id);
const [pierce, strike, stars, burn, overload] = spells;
const directSpells = { requireKind: DamageKind.Spell, damageOrigins: [DamageOrigin.ActionDirect] };
const openIgnore = 'if(statusRounds.wuxiang.open_vessel > 0, 0.12, 0)';
const brandIgnore = '0.02 * statusStacks.wuxiang.brand';
const still = 'resource.wuxiang.resource.still';
const fierce = 'resource.wuxiang.resource.fierce';
const known = (path: string, node: string) => 'known.wuxiang.passive.' + path + '.' + node;
const poise = '(' + known('compassion', 'poise') + ' + ' + known('wrath', 'poise') + ')';

function compileSkill(definition: SkillDef): SkillDef {
  if (definition.id === 'wuxiang.skill.mind') {
    const modifiers: CombatModifier[] = [
      { when: { requireKind: DamageKind.Spell }, magicAttackAdd: `floor(0.20 * level * (${still} + ${fierce})) * ${poise}` },
      { when: { ...directSpells, excludeSkillIds: spells }, defenseIgnoreAdd: `${openIgnore} + ${brandIgnore}` },
      { when: { ...directSpells, skillIds: [pierce, stars], targetOwnedStatus: { kind: 'wuxiang.fire_mark' } }, damageResultFactor: 1.1 },
      { when: { ...directSpells, skillIds: [pierce, stars], expression: `${fierce} > 0` }, damageResultFactor: `1 + 0.05 * ${known('compassion', 'mix')}` },
      { when: { ...directSpells, skillIds: [strike, burn], expression: 'targetEffective.speed > effective.speed' }, damageResultFactor: `1 + 0.1 * ${known('wrath', 'fast')}` },
      { when: { ...directSpells, skillIds: [pierce, stars], expression: `${known('compassion', 'rage')} > 0` }, hitResourceFactor: 0.8 },
    ];
    return { ...definition, modifiers };
  }
  const ignore = [openIgnore, brandIgnore];
  if (definition.id === stars) ignore.push(
    'if(skillLevel >= 90, 0.10, if(skillLevel >= 70, 0.06, if(skillLevel >= 60, 0.03, 0)))',
    `0.03 * ${still} * ${known('compassion', 'piercing')}`,
    `if(targets >= 5, 0.06, 0) * ${known('compassion', 'wide')}`,
  );
  if (definition.id === strike || definition.id === burn)
    ignore.push(`if(${still} > 0, 0.05, 0) * ${known('wrath', 'mix')}`);
  if (definition.id === overload) return {
    ...definition,
    effects: definition.effects.map(effect => effect.type === 'rule'
      ? { ...effect, dealsDirectDamage: true }
      : effect),
  };
  return {
    ...definition,
    effects: definition.effects.map(effect => effect.type === 'spellHit'
      ? { ...effect, defenseIgnore: `min(0.35, ${ignore.join(' + ')})` }
      : effect),
  };
}

export function compileWuxiangCombatPack(
  pack: ReturnType<typeof loadWuxiangCombatPack>,
) {
  const skills: SectSkillDefV6[] = pack.skills.map((definition) => ({
    ...sectSkillLearning(definition.id),
    kind: definition.tags.includes('passive') ? 'passive' : 'active',
    definition: compileSkill(definition),
  }));
  const skill = (id: string): SectSkillDefV6 => {
    const found = skills.find((s) => s.definition.id === id);
    if (!found) throw new Error('wuxiang-combat: 技能引用不存在：' + id);
    return found;
  };
  return {
    skills,
    baseSkills: pack.baseSkillIds.map(skill),
    skill,
    statuses: pack.statuses satisfies StatusDef[],
    resources: pack.resources,
  };
}
export const WUXIANG_COMBAT = compileWuxiangCombatPack(
  loadWuxiangCombatPack(raw),
);
