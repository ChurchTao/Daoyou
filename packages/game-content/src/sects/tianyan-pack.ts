import { DamageOrigin, EffectType, FormulaFamily, SkillTag, TargetMode, TargetSide } from '@daoyou/combat-core/enums';
import type { EffectWhen, Expr, SkillDef, SkillEffect, SpellImpactStatusEffects, SpellStrikeOverrides, StatusDef } from '@daoyou/combat-core/types';
import type { SectSkillDefV6 } from '@daoyou/game-domain/combat';
import { formatContentPackErrors } from '@daoyou/game-domain/content-pack-errors';
import { z } from 'zod';
import { validateSectExpressions } from './authoring-expressions.js';
import { attackEffects, combatCondition, combatExpression, configuredEffect, countsAsAttack, spellDamage, spellImpact, spellStrikeOverrides,
  statusApplication, statusApplicationWithFollowUp } from './combat-effect-shapes.js';
import { combatStatusShape } from './combat-status-shape.js';
import raw from './data/tianyan-combat.json' with { type: 'json' };
import { sectSkillLearning } from './skill-learning.js';

export const TIANYAN_ELEMENTS = ['wood', 'fire', 'earth', 'metal', 'water'] as const;

const id = z.string().regex(/^tianyan\.[a-z][a-z0-9_.]*$/);
const element = z.enum(TIANYAN_ELEMENTS);
const strike = spellDamage.pick({ coeff: true, power: true, resultFactor: true, defenseIgnore: true });

type Element = typeof TIANYAN_ELEMENTS[number];
type MarkApplication = Omit<Extract<SkillEffect, { type: 'applyStatus' }>, 'statusId'>;
type TianyanReaction = {
  name: string;
  mark: Element;
  kind: 'generate' | 'overcome';
  strikeOverrides?: SpellStrikeOverrides[];
  beforeStrike?: SpellImpactStatusEffects;
  afterImpact?: SkillEffect[];
  afterStrike?: SkillEffect[];
  afterAttack?: SkillEffect[];
  replaceOrdinaryAfterStrike?: true;
};
type TianyanPack = {
  $schema?: string;
  formatVersion: 1;
  contentRevision: number;
  skills: (Omit<SkillDef, 'effects'> & { element?: Element; effects?: SkillEffect[] })[];
  statuses: StatusDef[];
  ordinary: Record<Element, { strike: Omit<SpellStrikeOverrides, 'expression'>; markStatusId: string; afterStrike?: SkillEffect[] }>;
  reactions: Record<Element, TianyanReaction[]>;
  elementalFlow: {
    beforeAttack: SkillEffect[];
    reactionMechanics: Record<TianyanReaction['kind'], string>;
    mark: MarkApplication;
    generate: { afterStrike: SkillEffect[]; beforeReactionEffects: SkillEffect[]; afterReactionEffects: SkillEffect[] };
    overcome: { type: 'withTargets'; select: 'primary'; snapshots: Record<string, Expr>; effects: SkillEffect[]; markWhen: EffectWhen };
  };
};

export const TianyanCombatShape: z.ZodType<TianyanPack> = z.strictObject({
  $schema: z.string().optional(),
  formatVersion: z.literal(1),
  contentRevision: z.number().int().positive(),
  skills: z.array(z.strictObject({
    id,
    school: z.literal('tianyan'),
    name: z.string().min(1),
    description: z.string().min(1),
    tags: z.array(z.enum(SkillTag)).min(1),
    formula: z.enum(FormulaFamily).optional(),
    costMp: combatExpression,
    cooldownRounds: z.number().int().positive().optional(),
    failWithoutFallback: z.boolean().optional(),
    countsAsAttack,
    resourceCosts: z.array(z.strictObject({ resourceId: z.literal('combat.resource.rage'), amount: combatExpression })).optional(),
    requirement: combatExpression.optional(),
    sealBase: z.number().min(0).max(100).optional(),
    targeting: z.strictObject({
      side: z.enum(TargetSide),
      mode: z.enum(TargetMode).optional(),
      count: combatExpression.optional(),
      maxSelected: z.number().int().positive().optional(),
      requireSelectedPrimary: z.boolean().optional(),
    }),
    modifiers: z.array(z.strictObject({
      barrierDrainBonus: combatExpression,
      when: z.strictObject({
        expression: combatExpression.optional(),
        damageOrigins: z.array(z.enum(DamageOrigin)).optional(),
      }).optional(),
    })).optional(),
    element: element.optional(),
    effects: z.array(configuredEffect).min(1).optional(),
  }).refine(skill => skill.element || skill.effects?.length, { path: ['effects'], message: '需要配置五行反应表或效果' })).min(1),
  statuses: z.array(combatStatusShape.extend({ id, kind: id, school: z.literal('tianyan') })).min(1),
  ordinary: z.record(element, z.strictObject({
    strike,
    markStatusId: id,
    afterStrike: z.array(statusApplicationWithFollowUp).min(1).optional(),
  })),
  reactions: z.record(element, z.array(z.strictObject({
    name: z.string().min(1),
    mark: element,
    kind: z.enum(['generate', 'overcome']),
    strikeOverrides: z.array(spellStrikeOverrides).min(1).optional(),
    beforeStrike: spellImpact.optional(),
    afterImpact: attackEffects.optional(),
    afterStrike: attackEffects.optional(),
    afterAttack: attackEffects.optional(),
    replaceOrdinaryAfterStrike: z.literal(true).optional(),
  })).length(2)),
  elementalFlow: z.strictObject({
    beforeAttack: attackEffects,
    reactionMechanics: z.strictObject({ generate: id, overcome: id }),
    mark: statusApplication.omit({ statusId: true }),
    generate: z.strictObject({
      afterStrike: attackEffects,
      beforeReactionEffects: attackEffects,
      afterReactionEffects: attackEffects,
    }),
    overcome: z.strictObject({
      type: z.literal(EffectType.WithTargets),
      select: z.literal('primary'),
      snapshots: z.record(z.string().regex(/^[a-z][a-zA-Z0-9_]*$/), combatExpression),
      effects: attackEffects,
      markWhen: combatCondition,
    }),
  }),
});

const validated = TianyanCombatShape.superRefine((pack, ctx) => {
  const issue = (path: (string | number)[], message: string) => ctx.addIssue({ code: 'custom', path, message });
  const skills = new Set(pack.skills.map(skill => skill.id));
  const statuses = new Set(pack.statuses.map(status => status.id));
  function validateStatusApplications(value: unknown, path: (string | number)[] = []) {
    if (Array.isArray(value)) value.forEach((item, index) => validateStatusApplications(item, [...path, index]));
    else if (value && typeof value === 'object') {
      if ('type' in value && value.type === EffectType.ApplyStatus && 'statusId' in value &&
          typeof value.statusId === 'string' && !statuses.has(value.statusId))
        issue([...path, 'statusId'], '状态引用不存在：' + value.statusId);
      Object.entries(value).forEach(([key, item]) => validateStatusApplications(item, [...path, key]));
    }
  }
  if (skills.size !== pack.skills.length || statuses.size !== pack.statuses.length) issue([], '重复 ID');
  for (const key of TIANYAN_ELEMENTS) {
    if (!pack.skills.some(skill => skill.element === key)) issue(['skills'], '缺少五行神通：' + key);
    if (!statuses.has(pack.ordinary[key].markStatusId)) issue(['ordinary', key, 'markStatusId'], '缺少五行法印：' + key);
    const [first, second] = pack.reactions[key];
    if (first.mark === second.mark || first.kind === second.kind || first.mark === key || second.mark === key)
      issue(['reactions', key], '五行反应的旧印和生克类别须区分');
    const stages = [pack.ordinary[key], first, second];
    for (const [index, stage] of stages.entries()) {
      if ('replaceOrdinaryAfterStrike' in stage && stage.replaceOrdinaryAfterStrike && !stage.afterStrike)
        issue(['reactions', key, index - 1, 'afterStrike'], '替换普通命中效果时需要配置反应命中效果');
    }
  }
  for (const [index, skill] of pack.skills.entries()) {
    try { sectSkillLearning(skill.id); }
    catch { issue(['skills', index, 'id'], '缺少技能学习关系'); }
  }
  validateStatusApplications(pack);
  const { markWhen, ...overcome } = pack.elementalFlow.overcome;
  validateSectExpressions({ ...pack, elementalFlow: { ...pack.elementalFlow,
    overcome: { ...overcome, effects: [...overcome.effects, { when: markWhen }] },
  } }, issue, undefined, statuses);
}).safeParse(raw);
if (!validated.success)
  throw new Error(formatContentPackErrors('content/data/tianyan-combat.json', raw, validated.error.issues));

function compileElementalSkill(pack: TianyanPack, element: Element): SkillEffect {
  const ordinary = pack.ordinary[element];
  const flow = pack.elementalFlow;
  const mark = { ...flow.mark, statusId: ordinary.markStatusId };
  const base = { type: EffectType.SpellHit, ...ordinary.strike, origin: DamageOrigin.ActionDirect,
    formulaTargets: 1, completeAfterSourceDown: true } as const;
  const forms = pack.reactions[element].map(reaction => {
    const generated = reaction.kind === 'generate' ? flow.generate : undefined;
    const { markWhen, ...overcome } = flow.overcome;
    const onStanding: SkillEffect[] = [
      ...(reaction.replaceOrdinaryAfterStrike ? [] : ordinary.afterStrike ?? []),
      ...(reaction.afterStrike ?? []), ...(generated?.afterStrike ?? []),
    ];
    const afterStrike: SkillEffect[] = [...(reaction.afterImpact ?? [])];
    if (onStanding.length) afterStrike.push({ type: EffectType.WithTargets,
      when: { targetStanding: true, expression: '1 - combatEnded' }, effects: onStanding });
    const effects: SkillEffect[] = [{
      ...base, strikeOverrides: reaction.strikeOverrides, beforeImpact: reaction.beforeStrike,
      beforeAttack: [...flow.beforeAttack, { type: EffectType.EmitMechanic, mechanicId: flow.reactionMechanics[reaction.kind], name: reaction.name }],
      afterStrike,
      afterAttack: [...(generated?.beforeReactionEffects ?? []), ...(reaction.afterAttack ?? []), ...(generated?.afterReactionEffects ?? [])],
      afterAttempt: reaction.kind === 'overcome' ? [{ ...overcome, effects: [...overcome.effects, { ...mark, when: markWhen }] }] : [mark],
    }];
    return { when: { requireStatusIds: [pack.ordinary[reaction.mark].markStatusId] }, effects };
  });
  return { type: EffectType.ChooseEffects, choices: [
    { when: { invokedSkill: true }, effects: [base] }, ...forms,
    { effects: [{ ...base, beforeAttack: flow.beforeAttack,
      afterStrike: ordinary.afterStrike?.length ? [{ type: EffectType.WithTargets,
        when: { targetStanding: true, expression: '1 - combatEnded' }, effects: ordinary.afterStrike }] : undefined,
      afterAttempt: [mark],
    }] },
  ] };
}

export const TIANYAN_REACTIONS = validated.data.reactions;
export const TIANYAN_MARK_IDS = Object.fromEntries(TIANYAN_ELEMENTS.map(element => [element, validated.data.ordinary[element].markStatusId])) as
  Record<typeof TIANYAN_ELEMENTS[number], string>;
export const TIANYAN_SKILL_ELEMENTS = new Map(validated.data.skills.flatMap(skill => skill.element ? [[skill.id, skill.element] as const] : []));
export const TIANYAN_STATUSES = validated.data.statuses satisfies StatusDef[];
export const TIANYAN_SKILLS: SectSkillDefV6[] = validated.data.skills.map(({ element, effects = [], ...definition }) => ({
  ...sectSkillLearning(definition.id), kind: 'active',
  definition: { ...definition, effects: element ? [compileElementalSkill(validated.data, element), ...effects] : effects } satisfies SkillDef,
}));
