import { DamageOrigin, FormulaFamily, UnitKind } from '@daoyou/combat-core/enums';
import { type FormulaSet, type SchoolTerm, type SplashSpec, type StrikeFormulaInput, type Unit } from '@daoyou/combat-core/types';
import { DaoyouRule } from "@daoyou/game-content/combat/tuning"
import { cultivationModifiers } from './cultivation.js';

function clamp(min: number, max: number, value: number): number {
  return Math.min(max, Math.max(min, value))
}

export function normalAttackChanceFromDelta(delta: number, higherLevel: number): number {
  const scale = Math.max(
    DaoyouRule.hitChanceScale,
    higherLevel * DaoyouRule.normalAttackHitScalePerLevel,
  )
  return clamp(
    DaoyouRule.hitChanceFloor,
    DaoyouRule.hitChanceCeil,
    DaoyouRule.hitChanceBase +
      DaoyouRule.normalAttackHitBaselineGap / DaoyouRule.hitChanceScale +
      (delta - DaoyouRule.normalAttackHitBaselineGap) / scale,
  )
}

function finish(raw: number): number {
  return Math.max(DaoyouRule.minDamage, Math.floor(raw))
}

export function schoolTermValue(term: SchoolTerm | undefined, skillLevel: number): number {
  if (!term) return 0
  const n = skillLevel
  return (term.quad ?? 0) * n * n + (term.linear ?? 0) * n + (term.intercept ?? 0)
}

export function splashFactor(splash: SplashSpec | undefined, targetCount: number): number {
  if (!splash) return 1
  return Math.max(splash.floor, 1 - targetCount * splash.perTarget)
}

export function applyCultivate(base: number, diff: number): number {
  const modifier = cultivationModifiers(diff)
  return base * (1 + modifier.damageRate) + modifier.damageFlat
}

export function physicalBase(atk: number, def: number): number {
  if (atk <= 0) return DaoyouRule.minDamage
  const raw =
    def >= atk * DaoyouRule.unbrokenDefRatio
      ? atk * DaoyouRule.unbrokenAtkRatio
      : Math.max(0, atk - def)
  return Math.max(DaoyouRule.minDamage, raw * DaoyouRule.physicalCoefficient)
}

/** 人物技能附伤与攻防差一起吃技能、段数和分伤倍率，不吃狂暴或物理系数。 */
export function physicalDamage(
  input: Pick<StrikeFormulaInput, 'source' | 'coeff' | 'power' | 'fury' | 'furyMultiplier'>,
  defense: number,
  defenseCultivate: number,
): number {
  const { source, coeff, power } = input
  const attack = source.attrs.physicalAtk * (input.fury ? input.furyMultiplier ?? DaoyouRule.physicalFuryAtkMultiplier : 1)
  const base = physicalBase(attack, defense)
  const raw = source.kind === UnitKind.Player ? (base + power) * coeff : base * coeff + power
  return finish(applyCultivate(raw, source.attrs.attackCultivate - defenseCultivate))
}

export function attackDifferenceBase(attack: number, defense: number, difference: number, cap: number): number {
  return (attack - defense + Math.min(difference, cap)) * (difference > 0 ? 1.5 : 0.5)
}

/** 人物法攻放大后再减法防；法防达到放大后法攻的九成时，保底一成法攻。其他单位仍用法攻减法防。 */
function spellMargin(source: Unit, magicDef: number): number {
  const magicAtk = source.attrs.magicAtk
  if (source.kind !== UnitKind.Player) return magicAtk - magicDef
  const attack = Math.max(0, magicAtk) * DaoyouRule.playerSpellAttackScale
  if (attack <= 0) return 0
  if (magicDef >= attack * DaoyouRule.unbrokenDefRatio) return attack * DaoyouRule.unbrokenAtkRatio
  return Math.max(0, attack - magicDef)
}

/** 自动估分传入零法防、零抗法修炼，和实际打击共用倍率及取整顺序。 */
export function spellDamage(
  input: Pick<StrikeFormulaInput, 'source' | 'power' | 'skillLevel' | 'schoolTerm' | 'coeff' | 'splash' | 'targetCount' | 'postSplashPower'>,
  magicDef: number,
  resistSpellCultivate: number,
): number {
  const power = schoolTermValue(input.schoolTerm, input.skillLevel ?? 0) + input.power
  const base = spellMargin(input.source, magicDef) + power
  const raw = base * input.coeff * splashFactor(input.splash, input.targetCount ?? 1)
  return finish(applyCultivate(raw + (input.postSplashPower ?? 0), input.source.attrs.spellCultivate - resistSpellCultivate))
}

function magicStrike(input: StrikeFormulaInput): number {
  return spellDamage(input, input.target.attrs.magicDef, input.target.attrs.resistSpellCultivate)
}

/** 自动估分按零抗法修炼计算，派生与比例伤害直接使用给定点数。 */
export function fixedDamage(
  input: Pick<StrikeFormulaInput, 'source' | 'power' | 'origin' | 'percentageDamage' | 'spellCultivationCap'>,
  resistSpellCultivate: number,
): number {
  if (input.spellCultivationCap === undefined || input.percentageDamage || (input.origin ?? DamageOrigin.ActionDirect) !== DamageOrigin.ActionDirect)
    return input.power <= 0 ? 0 : finish(input.power)
  const { damageFlat } = cultivationModifiers(input.source.attrs.spellCultivate - resistSpellCultivate)
  return finish(Math.min(input.spellCultivationCap, input.power + damageFlat))
}

const families: Record<FormulaFamily, (input: StrikeFormulaInput) => number> = {
  [FormulaFamily.GuardBreak]: (input) => {
    const attack = input.source.attrs.physicalAtk * (input.fury ? input.furyMultiplier ?? DaoyouRule.physicalFuryAtkMultiplier : 1)
    const factor = input.target.flags.defending ? input.coeff : 1
    const raw = physicalBase(attack, input.target.attrs.physicalDef) * factor + input.power
    return finish(applyCultivate(raw, input.source.attrs.attackCultivate - input.target.attrs.defenseCultivate))
  },
  [FormulaFamily.AttackDifference]: (input) => {
    const attack = input.source.attrs.physicalAtk * (input.fury ? input.furyMultiplier ?? DaoyouRule.physicalFuryAtkMultiplier : 1)
    const difference = attack - input.target.attrs.physicalAtk
    const raw = attackDifferenceBase(attack, input.target.attrs.physicalDef, difference, input.power) * input.coeff
    return finish(applyCultivate(raw, input.source.attrs.attackCultivate - input.target.attrs.defenseCultivate))
  },
  [FormulaFamily.Physical]: (input) =>
    physicalDamage(input, input.target.attrs.physicalDef, input.target.attrs.defenseCultivate),
  [FormulaFamily.Spell]: magicStrike,
  [FormulaFamily.Fixed]: (input) => fixedDamage(input, input.target.attrs.resistSpellCultivate),
}

export function baseDamage(input: StrikeFormulaInput): number {
  return families[input.family](input)
}

export const daoyouFormulas: FormulaSet = {
  fluctuationMin: DaoyouRule.spellFluctuationMin,
  fluctuationMax: DaoyouRule.spellFluctuationMax,
  physicalFluctuationMin: DaoyouRule.physicalFluctuationMin,
  physicalFluctuationMax: DaoyouRule.physicalFluctuationMax,
  critMultiplier: DaoyouRule.critMultiplier,
  furyAtkMultiplier: DaoyouRule.physicalFuryAtkMultiplier,
  defendPhysicalFactor: DaoyouRule.defendPhysicalFactor,
  sealChanceCeil: DaoyouRule.sealChanceCeil,
  baseDamage,
  normalAttackHitChance(source, target) {
    const delta = source.attrs.hit - target.attrs.dodge
    return normalAttackChanceFromDelta(delta, Math.max(source.level, target.level))
  },
  sealHitChance(source, target, skillLevel, sealBase, additiveChance = 0, ceiling = DaoyouRule.sealChanceCeil) {
    const level = skillLevel ?? source.level
    const basePercent = (sealBase ?? DaoyouRule.sealChanceBase * 100)
    const combatLevel = Math.max(source.level, target.level)
    const pointScale = Math.max(
      DaoyouRule.hitChanceScale,
      combatLevel * DaoyouRule.sealPointScalePerLevel,
    )
    const percent =
      basePercent +
      (level - target.level) * DaoyouRule.sealLevelWeight +
      cultivationModifiers(source.attrs.spellCultivate - target.attrs.resistSpellCultivate).sealPercent +
      ((source.attrs.sealHit - target.attrs.sealResist) / pointScale) * 100 +
      additiveChance * 100
    const floor = DaoyouRule.sealChanceFloor * 100
    const ceil = clamp(DaoyouRule.sealChanceFloor, 1, ceiling) * 100
    if (percent < DaoyouRule.sealSoftFloorStart) {
      const span = DaoyouRule.sealSoftFloorStart - floor
      return Math.min(ceil, floor + span * Math.exp((percent - DaoyouRule.sealSoftFloorStart) / span)) / 100
    }
    const softCeilStart = Math.min(DaoyouRule.sealSoftCeilStart, ceil)
    if (percent > softCeilStart) {
      const span = ceil - softCeilStart
      return span === 0 ? ceil / 100 : (softCeilStart + span * (1 - Math.exp(-(percent - softCeilStart) / span))) / 100
    }
    return percent / 100
  },
  fleeChance(unit, enemies) {
    const averageEnemySpeed =
      enemies.length === 0
        ? 0
        : enemies.reduce((sum: number, enemy: Unit) => sum + enemy.attrs.speed, 0) /
          enemies.length
    return clamp(
      DaoyouRule.fleeChanceFloor,
      DaoyouRule.fleeChanceCeil,
      DaoyouRule.fleeChanceBase +
        (unit.attrs.speed - averageEnemySpeed) / DaoyouRule.hitChanceScale,
    )
  },
}
