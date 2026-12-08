import { z } from 'zod';
import { ATTR_NAMES, BUILTIN_SKILL_ID } from '@daoyou/combat-core/constants';
import { DamageOrigin, EffectType, HookAim, HookName, SkillTag, UnitKind } from '@daoyou/combat-core/enums';

export const lxId = z.string().regex(/^lingxiao\.[a-z][a-z0-9_.]*$/);
export const lxText = z.string().min(1).max(500);
export const lxNumber = z.number().nonnegative();
export const lxExpr = z.union([z.number(), z.string().min(1).max(300)]);
export const lxRage = z.literal('combat.resource.rage');
const ratio = lxNumber.max(1);
export const lxAttackFactors = z.array(lxNumber).min(1).max(9);

const when = z.strictObject({
  expression: lxExpr.optional(),
  skillIds: z.array(z.union([lxId, z.literal(BUILTIN_SKILL_ID.Attack)])).optional(),
  skillTags: z.array(z.enum(SkillTag)).optional(),
  excludeSkillTags: z.array(z.enum(SkillTag)).optional(),
  requireKind: z.literal('physical').optional(),
  requireStatusIds: z.array(lxId).optional(),
  sourceBarrierId: lxId.optional(),
  sourceInitialHpRatioBelow: ratio.optional(),
  sourceStanding: z.boolean().optional(),
  targetEnemy: z.boolean().optional(),
  foeKind: z.enum(UnitKind).optional(),
  sourceHpRatioBelow: ratio.optional(),
  actionDirectPhysicalKill: z.boolean().optional(),
  actionPhysicalHit: z.boolean().optional(),
  afterIdleRound: z.boolean().optional(),
  singleTargetPhysicalSkill: z.boolean().optional(),
  oncePerRound: z.boolean().optional(),
  oncePerBattle: z.boolean().optional(),
  damageOrigins: z.array(z.enum(DamageOrigin)).optional(),
});
export const lxModifier = z.strictObject({
  when: when.optional(),
  damageResultFactor: lxExpr.optional(),
  physicalAttackAdd: lxExpr.optional(),
  critChanceAdd: lxExpr.optional(),
  defenseIgnoreAdd: lxExpr.optional(),
  damageTakenBonus: lxExpr.optional(),
  recoverySkipChance: ratio.optional(),
  lowHpBarrierId: lxId.optional(),
  physicalAttackFactors: lxAttackFactors.optional(),
  secondaryResultFactorAdd: ratio.optional(),
  physicalGuardChanceAdd: ratio.optional(),
  physicalGuardCounterAdd: ratio.optional(),
  divineRevivalChanceTakenAdd: z.number().min(-1).max(1).optional(),
  barrierPowerAdd: lxExpr.optional(),
  resourceGain: z.strictObject({ resourceId: lxRage, amount: lxNumber.int() }).optional(),
  statusDurationAdd: z.strictObject({ statusId: lxId, amount: lxNumber.int() }).optional(),
});
export const lxEffect = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal(EffectType.PhysicalHit), hits: lxExpr.optional(), coeff: lxNumber.optional(),
    attackFactors: lxAttackFactors.optional(), targetResultFactors: z.array(ratio).min(1).max(4).optional(),
    resultFactor: ratio.optional(), power: lxExpr.optional(), checkHit: z.boolean().optional() }),
  z.strictObject({ type: z.literal(EffectType.ApplyStatus), statusId: lxId, duration: lxExpr,
    self: z.boolean().optional(), allowDowned: z.boolean().optional(), when: when.optional() }),
  z.strictObject({ type: z.literal(EffectType.ModifyResource), resourceId: lxRage, amount: lxExpr, when: when.optional() }),
  z.strictObject({ type: z.literal(EffectType.SkipNextAction) }),
  z.strictObject({ type: z.literal(EffectType.Heal), power: lxExpr, fixedBase: z.boolean().optional(),
    includeHealPower: z.boolean().optional(), when: when.optional(), self: z.boolean().optional() }),
  z.strictObject({ type: z.literal(EffectType.ApplyBarrier), id: lxId, kind: lxId, name: lxText,
    power: lxExpr, duration: lxExpr, expireSameRound: z.boolean().optional(),
    breakStatus: z.strictObject({ id: lxId, duration: lxNumber.int().min(1) }).optional() }),
  z.strictObject({ type: z.literal(EffectType.ModifyFact), key: z.string().regex(/^lingxiao_[a-z_]+$/), value: lxExpr }),
  z.strictObject({ type: z.literal(EffectType.ModifyStatusDuration), amount: lxExpr,
    kinds: z.array(lxId), maxRemaining: lxNumber.int().min(1) }),
  z.strictObject({ type: z.literal(EffectType.SurviveFatal) }),
]);
export const lxHook = z.strictObject({
  on: z.enum(HookName),
  sourceIsSelf: z.boolean().optional(),
  sourceIsEnemy: z.boolean().optional(),
  targetIsSelf: z.boolean().optional(),
  aim: z.enum(HookAim).optional(), when: when.optional(),
  chance: lxExpr.optional(), effects: z.array(lxEffect).min(1),
});
export const lxPanel = z.array(z.strictObject({ attr: z.enum(ATTR_NAMES), mode: z.enum(['add', 'multiply']), value: lxNumber }));
