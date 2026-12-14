export const PVP_FATIGUE = {
  fullRecoveryRounds: 30,
  reductionPerRoundPercent: 2,
  maxReductionPercent: 60,
} as const;

/** Daoyou 首版梦幻式规则常量。公式只从此处取数，不在内容中散落。 */
export const DaoyouRule = {
  spellFluctuationMin: 0.95,
  spellFluctuationMax: 1.05,
  physicalFluctuationMin: 0.9,
  physicalFluctuationMax: 1.1,
  critMultiplier: 2,
  physicalFuryAtkMultiplier: 1.5,
  defendPhysicalFactor: 0.5,
  physicalCoefficient: 1.3,
  // 人物法攻先乘此系数再减法防。武器白字物攻远高于法攻，物理结算另有上面的 1.3；
  // 1.7 使同境界、全力量对全灵力的单体系数伤害接近。灵兽和敌人的法攻已按自身曲线标定，不乘。
  playerSpellAttackScale: 1.7,
  unbrokenDefRatio: 0.9,
  unbrokenAtkRatio: 0.1,
  cultivateRate: 0.02,
  cultivateFlat: 5,
  // 存储与战斗属性仍使用炼体等级；60 级连续映射为 25 级等效修炼。
  cultivateLevelScale: 25 / 60,
  hitChanceFloor: 0.45,
  hitChanceCeil: 1,
  hitChanceBase: 0.5,
  hitChanceScale: 200,
  normalAttackHitBaselineGap: 80,
  normalAttackHitScalePerLevel: 4,
  sealChanceFloor: 0.2,
  sealChanceCeil: 0.95,
  sealChanceBase: 0.55,
  sealSoftFloorStart: 30,
  sealSoftCeilStart: 75,
  sealLevelWeight: 1,
  sealCultivateRate: 2,
  sealPointScalePerLevel: 4,
  fleeChanceFloor: 0.1,
  fleeChanceCeil: 0.9,
  fleeChanceBase: 0.4,
  minDamage: 1,
  maxRounds: 150,
} as const
