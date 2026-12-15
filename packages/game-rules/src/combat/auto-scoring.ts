import { FormulaFamily } from '@daoyou/combat-core/enums';
import type { StrikeFormulaInput, Unit } from '@daoyou/combat-core/types';
import { DaoyouRule } from '@daoyou/game-content/combat/tuning';
import { applyCultivate, attackDifferenceBase, fixedDamage, normalAttackChanceFromDelta, physicalDamage, spellDamage } from './daoyou/formulas.js';
import { cultivationModifiers } from './daoyou/cultivation.js';

/** 公开气血比例低于此值时，给自动估分一小段收尾加分。 */
export const ENEMY_EXECUTE_HP_RATIO = 0.2;
export const ENEMY_EXECUTE_BONUS = 8;

/** Give public bars an estimated scale using only the actor's own panel. */
export function estimateVisibleResources(source: Unit, target: Unit): Unit {
  const maxHp = Math.max(1, source.attrs.maxHp) * Math.max(0.5, Math.min(2, target.level / source.level));
  const maxMp = source.attrs.maxMp;
  return { ...target, attrs: {
    ...target.attrs, maxHp, maxMp,
    hp: maxHp * (target.attrs.hp / Math.max(1, target.attrs.maxHp)),
    mp: maxMp * (target.attrs.mp / Math.max(1, target.attrs.maxMp)),
  } };
}

const PUBLIC_FACTS = new Set(['isCharacter', 'isBeast']);

/** 表达式是否读取了敌方不可见面板。人物／灵兽类别仍算公开。 */
export function expressionReadsHiddenTarget(expression: string): boolean {
  if (
    expression.includes('targetEffective.') ||
    expression.includes('targetDefending') ||
    expression.includes('targetKnown.')
  )
    return true;
  return [...expression.matchAll(/targetFact\.([A-Za-z0-9_]+)/g)].some(
    (match) => !PUBLIC_FACTS.has(match[1] ?? ''),
  );
}

function clamp(min: number, max: number, value: number): number {
  return Math.min(max, Math.max(min, value));
}

function finish(raw: number): number {
  return Math.max(DaoyouRule.minDamage, Math.floor(raw));
}

/**
 * 对敌伤害只保留施法者自己的输出。
 * 对方防御、攻击及其决定的伤害分支不参与估分。
 */
export function visibleOutgoingDamage(input: Pick<StrikeFormulaInput,
  'source' | 'family' | 'coeff' | 'power' | 'postSplashPower' | 'percentageDamage' | 'origin' |
  'schoolTerm' | 'splash' | 'spellCultivationCap'> & Required<Pick<StrikeFormulaInput, 'skillLevel' | 'targetCount'>>): number {
  const { source, family, coeff, power } = input;
  if (family === FormulaFamily.Fixed) return fixedDamage(input, 0);
  if (family === FormulaFamily.AttackDifference) {
    // 与普攻忽略敌方防御的估值一致，只用自身物攻估算有上限的正攻差收益。
    const attack = source.attrs.physicalAtk;
    const base = attackDifferenceBase(attack, 0, attack, power);
    return finish(applyCultivate(base * coeff, source.attrs.attackCultivate));
  }
  if (family === FormulaFamily.Spell)
    return spellDamage(input, 0, 0);
  if (family === FormulaFamily.Physical || family === FormulaFamily.GuardBreak)
    return physicalDamage({ source, coeff: family === FormulaFamily.GuardBreak ? 1 : coeff, power, fury: false }, 0, 0);
  throw new Error(`未知伤害公式 ${family satisfies never}`);
}

/** 命中只保留自己的命中和双方可见等级，不减对方闪避。 */
export function visibleNormalAttackHitChance(source: Unit, targetLevel: number): number {
  return normalAttackChanceFromDelta(source.attrs.hit, Math.max(source.level, targetLevel));
}

/** 封印只保留自己的命中、修为和双方可见等级，不减对方抵抗。 */
export function visibleSealHitChance(
  source: Unit,
  targetLevel: number,
  skillLevel: number | undefined,
  sealBase: number | undefined,
  additiveChance = 0,
  ceiling: number = DaoyouRule.sealChanceCeil,
): number {
  const level = skillLevel ?? source.level;
  const basePercent = sealBase ?? DaoyouRule.sealChanceBase * 100;
  const combatLevel = Math.max(source.level, targetLevel);
  const pointScale = Math.max(
    DaoyouRule.hitChanceScale,
    combatLevel * DaoyouRule.sealPointScalePerLevel,
  );
  const percent =
    basePercent +
    (level - targetLevel) * DaoyouRule.sealLevelWeight +
    cultivationModifiers(source.attrs.spellCultivate).sealPercent +
    (source.attrs.sealHit / pointScale) * 100 +
    additiveChance * 100;
  const floor = DaoyouRule.sealChanceFloor * 100;
  const ceil = clamp(DaoyouRule.sealChanceFloor, 1, ceiling) * 100;
  if (percent < DaoyouRule.sealSoftFloorStart) {
    const span = DaoyouRule.sealSoftFloorStart - floor;
    return (
      Math.min(ceil, floor + span * Math.exp((percent - DaoyouRule.sealSoftFloorStart) / span)) /
      100
    );
  }
  const softCeilStart = Math.min(DaoyouRule.sealSoftCeilStart, ceil);
  if (percent > softCeilStart) {
    const span = ceil - softCeilStart;
    if (span === 0) return ceil / 100;
    return (
      (softCeilStart +
        span * (1 - Math.exp(-(percent - softCeilStart) / span))) /
      100
    );
  }
  return percent / 100;
}
