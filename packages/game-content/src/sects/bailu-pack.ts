import { combatStatusShape } from './combat-status-shape.js';
import { allSelection, combatCondition, countsAsAttack, configuredEffect, expressionMap, stagedSpell, statusApplicationWithFollowUp } from './combat-effect-shapes.js';
import type { EffectWhen, Expr, SkillEffect, SkillHook } from '@daoyou/combat-core/types';
import { z } from 'zod';
import { formatContentPackErrors } from '@daoyou/game-domain/content-pack-errors';
import { FormulaFamily, SkillTag } from '@daoyou/combat-core/enums';
import type { SkillDef, SkillTargeting, StatusDef } from '@daoyou/combat-core/types';
import type { SectSkillDefV6 } from '@daoyou/game-domain/combat';
import { validateSectExpressions } from './authoring-expressions.js';
import { sectSkillLearning } from './skill-learning.js';
import { blEffect, blExpr, blHook, blId, blModifier, blStatus, blTargeting } from './bailu-shapes.js';
import raw from './data/bailu-combat.json' with { type: 'json' };

type SealAttempt = Extract<SkillEffect, { type: 'applyStatus' }>;
type SpellHit = Extract<SkillEffect, { type: 'spellHit' }>;
const sealAttemptShape: z.ZodType<SealAttempt> = statusApplicationWithFollowUp.omit({ afterResolved: true }).extend({ statusId: blId });

type SpellSequence = {
  strike: SpellHit;
  directResultFactor: Expr;
  snapshots: Record<string, Expr>;
  memberSnapshots: Record<string, Expr>;
  seal: { skillId: string; branchId: string; chance: Expr; when: EffectWhen };
  repeat: {
    when: EffectWhen; chance: Expr; branchId: string; mechanicId: string; name: string;
    select: SkillTargeting; additional: SkillTargeting; snapshots: Record<string, Expr>;
    strike: SpellHit; sealChance: Expr;
  };
  afterAction: SkillEffect[];
};
const spellSequenceShape: z.ZodType<SpellSequence> = z.strictObject({
  strike: stagedSpell,
  directResultFactor: blExpr,
  snapshots: expressionMap,
  memberSnapshots: expressionMap,
  seal: z.strictObject({ skillId: blId, branchId: z.string().min(1), chance: blExpr, when: combatCondition }),
  repeat: z.strictObject({
    when: combatCondition, chance: blExpr, branchId: z.string().min(1), mechanicId: z.string().min(1), name: z.string().min(1),
    select: allSelection, additional: allSelection, snapshots: expressionMap,
    strike: stagedSpell, sealChance: blExpr,
  }),
  afterAction: z.array(configuredEffect).max(16),
});

type BailuAuthoredSkill = SkillDef & {
  sealAction?: {
    attempt: SealAttempt;
    baseAdjustment?: Expr;
    directAdjustment?: Expr;
    beforeFollowUps?: SkillEffect[];
    afterFollowUps?: SkillEffect[];
  };
  sampleSeals?: { skillIds: string[]; chanceFactor: Expr; forceSeal?: Expr };
  spellSequence?: SpellSequence;
};
type BailuCombatPack = {
  $schema?: string;
  formatVersion: 1;
  contentRevision: number;
  baseSkillIds: string[];
  skills: BailuAuthoredSkill[];
  statuses: StatusDef[];
  sealFlow: {
    baseAdjustment: Expr;
    directAdjustment: Expr;
    followUps: SkillEffect[];
    review?: { skillId: string; chance: Expr; branchId: string; when: EffectWhen };
  };
};

export const BailuCombatPackShape: z.ZodType<BailuCombatPack> = z.strictObject({
  $schema: z.string().optional(), formatVersion: z.literal(1), contentRevision: z.number().int().positive(),
  baseSkillIds: z.array(blId).min(1),
  sealFlow: z.strictObject({
    baseAdjustment: blExpr,
    directAdjustment: blExpr,
    followUps: z.array(configuredEffect),
    review: z.strictObject({
      skillId: blId, chance: blExpr, branchId: z.string().min(1), when: combatCondition,
    }).optional(),
  }),
  skills: z.array(z.strictObject({
    id: blId, name: z.string().min(1).max(80), school: z.literal('bailu'), description: z.string().min(1).max(1000),
    countsAsAttack, tags: z.array(z.enum(SkillTag)).min(1), targeting: blTargeting, effects: z.array(z.union([blEffect, configuredEffect])),
    sealAction: z.strictObject({
      attempt: sealAttemptShape,
      baseAdjustment: blExpr.optional(),
      directAdjustment: blExpr.optional(),
      beforeFollowUps: z.array(configuredEffect).optional(),
      afterFollowUps: z.array(configuredEffect).optional(),
    }).optional(),
    sampleSeals: z.strictObject({
      skillIds: z.array(blId).min(1).max(16),
      chanceFactor: blExpr,
      forceSeal: blExpr.optional(),
    }).optional(),
    spellSequence: spellSequenceShape.optional(),
    costMp: blExpr.optional(), costHp: blExpr.optional(), requireHpRatio: z.number().min(0).max(1).optional(), requirement: blExpr.optional(),
    resourceCosts: z.array(z.strictObject({ resourceId: z.string().min(1), amount: blExpr })).optional(),
    cooldownRounds: z.number().int().positive().optional(), initialCooldownRounds: z.number().int().nonnegative().optional(), selfCleanse: z.literal(true).optional(),
    failWithoutFallback: z.literal(true).optional(),
    sealBase: z.number().min(0).max(100).optional(), sealChanceCeil: z.number().min(0).max(1).optional(),
    formula: z.enum(FormulaFamily).optional(), schoolTerm: z.strictObject({ quad: z.number().optional(), linear: z.number().optional(), intercept: z.number().optional() }).optional(),
    splash: z.strictObject({ perTarget: z.number().min(0).max(1), floor: z.number().min(0).max(1) }).optional(),
    modifiers: z.array(blModifier).optional(), hooks: z.array(blHook).optional(),
  })).min(1),
  statuses: z.array(z.union([blStatus, combatStatusShape.extend({ id: blId, kind: blId })])).min(1),
});

function compileSealAttempt(blueprint: BailuAuthoredSkill, flow: BailuCombatPack['sealFlow'],
  options: { direct?: boolean; forceSeal?: Expr; chanceFactor?: Expr } = {}): SealAttempt {
  const action = blueprint.sealAction!;
  const adjustment = [flow.baseAdjustment, action.baseAdjustment,
    ...(options.direct ? [flow.directAdjustment, action.directAdjustment] : [])]
    .filter(value => value !== undefined).map(value => `(${value})`).join(' + ');
  return {
    ...action.attempt,
    statusSkill: { id: blueprint.id, name: blueprint.name, tags: blueprint.tags,
      sealBase: blueprint.sealBase, sealChanceCeil: blueprint.sealChanceCeil },
    sealBaseAdd: adjustment,
    forceSeal: options.forceSeal,
    chanceFactor: options.chanceFactor,
    afterApplied: options.direct ? action.attempt.afterApplied : undefined,
  };
}

function compileBailuEffects(blueprint: BailuAuthoredSkill, pack: BailuCombatPack): SkillEffect[] {
  const findSeal = (id: string) => pack.skills.find(skill => skill.id === id && skill.sealAction)!;
  const { sealFlow } = pack;
  if (blueprint.spellSequence) {
    const sequence = blueprint.spellSequence;
    return [...compileSpellSequence(sequence, compileSealAttempt(findSeal(sequence.seal.skillId), sealFlow, { forceSeal: 1 }),
      blueprint.targeting.count ?? 1), ...blueprint.effects];
  }
  if (blueprint.sealAction) {
    const review = sealFlow.review;
    const followUps = [...blueprint.sealAction.beforeFollowUps ?? [], ...sealFlow.followUps];
    if (review) followUps.push({
      type: 'randomBranch', branchId: review.branchId, chance: review.chance, when: review.when,
      successEffects: [compileSealAttempt(findSeal(review.skillId), sealFlow, { forceSeal: 1 })],
      failureEffects: [],
    });
    followUps.push(...blueprint.sealAction.afterFollowUps ?? []);
    return [{
      type: 'chooseEffects',
      choices: [
        { when: { invokedSkill: false, excludeSpellRepeat: true }, effects: [{
          ...compileSealAttempt(blueprint, sealFlow, { direct: true }), afterResolved: followUps,
        }] },
        { effects: [compileSealAttempt(blueprint, sealFlow)] },
      ],
    }, ...blueprint.effects];
  }
  if (blueprint.sampleSeals) {
    return [{
      type: 'sampleEffects', perTarget: true,
      choices: blueprint.sampleSeals.skillIds.map(id => [compileSealAttempt(findSeal(id), sealFlow, blueprint.sampleSeals)]),
    }, ...blueprint.effects];
  }
  return blueprint.effects;
}

function compileSpellSequence(sequence: SpellSequence, seal: SealAttempt, count: Expr): SkillEffect[] {
  const attachSeal = (strike: SpellHit, chance: Expr, attempt: SealAttempt): SpellHit => ({
    ...strike,
    primaryInGroup: true,
    afterAttack: [...strike.afterAttack ?? [], {
      type: 'withTargets', select: 'groupPrimary', when: sequence.seal.when,
      effects: [{
        type: 'randomBranch', branchId: sequence.seal.branchId, chance,
        successEffects: [attempt], failureEffects: [],
      }],
    }],
  });
  const repeat = sequence.repeat;
  const repeatStrike = attachSeal(repeat.strike, repeat.sealChance, { ...seal, origin: repeat.strike.origin });
  const afterSeal: SkillEffect = {
    type: 'withTargets', select: repeat.select, additional: { ...repeat.additional, count: `max(0, (${count}) - 1)` },
    when: repeat.when, snapshots: repeat.snapshots, memberSnapshots: sequence.memberSnapshots,
    effects: [{
      type: 'randomBranch', branchId: repeat.branchId, chance: repeat.chance,
      successEffects: [
        { type: 'emitMechanic', mechanicId: repeat.mechanicId, name: repeat.name },
        repeatStrike,
      ],
      failureEffects: [],
    }],
  };
  const direct = attachSeal({ ...sequence.strike, resultFactor: sequence.directResultFactor },
    sequence.seal.chance, { ...seal, afterApplied: [...seal.afterApplied ?? [], afterSeal] });
  return [{
    type: 'withTargets', snapshots: sequence.snapshots, memberSnapshots: sequence.memberSnapshots,
    effects: [{
      type: 'chooseEffects',
      choices: [
        { when: { invokedSkill: false, excludeSpellRepeat: true }, effects: [direct, ...sequence.afterAction] },
        { effects: [{ ...sequence.strike, primaryInGroup: true }] },
      ],
    }],
  }];
}

export function validateBailuHookCasts(hooks: readonly SkillHook[] | undefined, issue: (index: number) => void) {
  hooks?.forEach((hook, index) => {
    const casts = hook.effects.filter(effect => effect.type === 'invokeSkill');
    if (hook.followUpCommand === 'invokedSkill' ? casts.length !== 1 : casts.length > 0) issue(index);
  });
}

export function validateBailuReferences(data: unknown, ids: Set<string>, issue: (path: (string | number)[], message: string) => void, path: (string | number)[] = []) {
  if (Array.isArray(data)) { data.forEach((value, i) => validateBailuReferences(value, ids, issue, [...path, i])); return; }
  if (!data || typeof data !== 'object') return;
  for (const [key, value] of Object.entries(data)) {
    const refs = ['skillId', 'statusId'].includes(key) ? [value] : ['skillIds', 'statusIds', 'resolvedStatusIds', 'requireStatusIds', 'requireAbsentStatusIds', 'deprioritizeStatusIds', 'grantSkills', 'foundationPassives', 'passives', 'revokeSkillIds'].includes(key) && Array.isArray(value) ? value : [];
    for (const ref of refs) if (typeof ref === 'string' && ref.startsWith('bailu.') && !ids.has(ref)) issue([...path, key], '引用不存在：' + ref);
    validateBailuReferences(value, ids, issue, [...path, key]);
  }
}

export function loadBailuCombatPack(data: unknown) {
  const result = BailuCombatPackShape.superRefine((pack, ctx) => {
    const issue = (path: (string | number)[], message: string) => ctx.addIssue({ code: 'custom', path, message });
    const ids = [...pack.skills, ...pack.statuses].map(entry => entry.id);
    if (new Set(ids).size !== ids.length) issue([], '重复 ID');
    for (const id of pack.baseSkillIds) if (!pack.skills.some(skill => skill.id === id)) issue(['baseSkillIds'], '技能引用不存在：' + id);
    if (new Set(pack.baseSkillIds).size !== pack.baseSkillIds.length) issue(['baseSkillIds'], '重复技能引用');
    const seals = new Set(pack.skills.filter(skill => skill.sealAction).map(skill => skill.id));
    if (pack.sealFlow.review && !seals.has(pack.sealFlow.review.skillId))
      issue(['sealFlow', 'review', 'skillId'], '必须引用已声明判封效果的技能');
    for (const skill of pack.skills) {
      validateBailuHookCasts(skill.hooks, index => issue(['skills', skill.id, 'hooks', index], '追加施法须声明 invokedSkill 并指定一个顶层 invokeSkill 效果'));
      try { sectSkillLearning(skill.id); } catch { issue(['skills', skill.id], '缺少技能学习关系'); }
      if (!skill.effects.length && !skill.modifiers?.length && !skill.hooks?.length && !skill.sealAction && !skill.sampleSeals && !skill.spellSequence)
        issue(['skills', skill.id], '技能缺少实际效果');
      if (skill.sampleSeals?.skillIds.some(id => !seals.has(id)))
        issue(['skills', skill.id, 'sampleSeals'], '必须引用已声明判封效果的技能');
      if (skill.spellSequence && !seals.has(skill.spellSequence.seal.skillId))
        issue(['skills', skill.id, 'spellSequence', 'seal', 'skillId'], '必须引用已声明判封效果的技能');
    }
    validateBailuReferences(pack, new Set(ids), issue);
    if (!ctx.issues.length) validateSectExpressions({
      statuses: pack.statuses,
      skills: pack.skills.map(compileBailuSkill.bind(undefined, pack)),
    }, issue);
  }).safeParse(data);
  if (!result.success) throw new Error(formatContentPackErrors('content/data/bailu-combat.json', data, result.error.issues));
  return result.data;
}

export function compileBailuCombatPack(pack: ReturnType<typeof loadBailuCombatPack>) {
  const skills: SectSkillDefV6[] = pack.skills.map(blueprint => compileBailuSkill(pack, blueprint)).map(definition => ({
    ...sectSkillLearning(definition.id),
    kind: definition.tags.includes(SkillTag.Passive) ? 'passive' : 'active',
    definition,
  }));
  const skill = (id: string): SectSkillDefV6 => {
    const found = skills.find(entry => entry.definition.id === id);
    if (!found) throw new Error('bailu-combat: 技能引用不存在：' + id);
    return found;
  };
  return { skills, baseSkills: pack.baseSkillIds.map(skill), skill, statuses: pack.statuses satisfies StatusDef[] };
}
function compileBailuSkill(pack: BailuCombatPack, blueprint: BailuAuthoredSkill): SkillDef {
  const definition = { ...blueprint, effects: compileBailuEffects(blueprint, pack) };
  delete definition.sealAction;
  delete definition.sampleSeals;
  delete definition.spellSequence;
  return definition;
}
export const BAILU_COMBAT = compileBailuCombatPack(loadBailuCombatPack(raw));
