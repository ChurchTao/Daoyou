import { CommandType, HpZeroOutcome, UnitKind } from '@daoyou/combat-core/enums';
import { type FormulaSet, type Ruleset } from '@daoyou/combat-core/types';
import { reselectSectDefaultCommand } from '../auto.js';
import { DaoyouRule } from "@daoyou/game-content/combat/tuning"
import { pvpRecoveryMultiplier } from '../pvp.js';
import { applyWanqiaoRule, bindWanqiaoBattleRules } from './wanqiao.js';
import { applyWuxiangRule, bindWuxiangBattleRules } from './wuxiang.js';
import { applyBailuRule, bindBailuBattleRules } from './bailu.js';
import { applyDaleiyinRule, bindDaleiyinBattleRules, daleiyinTargetEligible, daleiyinTargetNote } from './daleiyin.js';
import { applyJiujieRule, bindJiujieBattleRules } from './jiujie.js';
import { applyTianyanRule, bindTianyanBattleRules, tianyanNewBarrierAmount, tianyanTargetEligible } from './tianyan.js';
import { applyYouduRule, bindYouduBattleRules } from './youdu.js';
import { applyXiaoyueRule, bindXiaoyueBattleRules, xiaoyuePassiveHooks, xiaoyueProtector } from './xiaoyue.js';
import {
  applyCultivate,
  baseDamage,
  daoyouFormulas,
  daoyouFormulasV3,
  physicalBase,
  schoolTermValue,
  spellBase,
  splashFactor,
} from "./formulas.js"

export {
  applyCultivate,
  baseDamage,
  DaoyouRule,
  daoyouFormulas,
  daoyouFormulasV3,
  physicalBase,
  schoolTermValue,
  spellBase,
  splashFactor,
}

export type DaoyouRulesetOptions = {
  formulas?: Partial<FormulaSet>
  maxRounds?: number
}

export function createDaoyouRuleset(options: DaoyouRulesetOptions = {}): Ruleset {
  const overlay = options.formulas ?? {}
  const formulas: FormulaSet = { ...daoyouFormulas, ...overlay }
  if (overlay.fluctuationMin !== undefined && overlay.physicalFluctuationMin === undefined) {
    formulas.physicalFluctuationMin = overlay.fluctuationMin
  }
  if (overlay.fluctuationMax !== undefined && overlay.physicalFluctuationMax === undefined) {
    formulas.physicalFluctuationMax = overlay.fluctuationMax
  }
  return {
    name: "daoyou-rules-v1",
    protectionTargetRatio: 0.3,
    maxRounds: options.maxRounds ?? DaoyouRule.maxRounds,
    formulas,
    hpZeroOutcome(unit) {
      return unit.kind === UnitKind.Player ? HpZeroOutcome.Downed : HpZeroOutcome.Dead
    },
    decideCommand({ unit, enemies }) {
      if (unit.flags.auto && unit.lastCommand && unit.lastCommand.type !== CommandType.Auto) {
        return unit.lastCommand
      }
      const target = enemies[0]
      return target
        ? { type: CommandType.Attack, target: target.id }
        : { type: CommandType.Defend }
    },
  }
}

export const daoyouDeterministicRuleset = createDaoyouRuleset({
  formulas: { fluctuationMin: 1, fluctuationMax: 1 },
})

export const daoyouRuleset = createDaoyouRuleset()

/** Current runtime rules; configurable base rules above support pure formula checks. */
export const daoyouRulesetV6: Ruleset = {
  ...createDaoyouRuleset({ formulas: daoyouFormulasV3, maxRounds: 100 }),
  name: 'daoyou-rules-v6',
  deferredPlayerCommands: true,
  hpRecoveryMultiplier: pvpRecoveryMultiplier,
  reservePassiveHooks: xiaoyuePassiveHooks,
  selectProtector: xiaoyueProtector,
  reselectCommand: reselectSectDefaultCommand,
  filterSkillTarget: (ctx, source, target, skill) =>
    daleiyinTargetEligible(ctx, source, target, skill) && tianyanTargetEligible(ctx, source, target, skill),
  skillTargetNote: daleiyinTargetNote,
  newBarrierAmount: tianyanNewBarrierAmount,
  bindBattleRules(ctx) {
    bindWuxiangBattleRules(ctx);
    bindBailuBattleRules(ctx);
    bindXiaoyueBattleRules(ctx);
    bindWanqiaoBattleRules(ctx);
    bindYouduBattleRules(ctx);
    bindJiujieBattleRules(ctx);
    bindDaleiyinBattleRules(ctx);
    bindTianyanBattleRules(ctx);
  },
  applyRuleEffect(ctx, key, source, skill, targets) {
    if (key.startsWith('bailu.')) applyBailuRule(ctx, key, source, skill, targets);
    if (key.startsWith('wuxiang.')) applyWuxiangRule(ctx, key, source, skill, targets);
    if (key.startsWith('wanqiao.')) applyWanqiaoRule(ctx, key, source, skill, targets);
    if (key.startsWith('xiaoyue.')) applyXiaoyueRule(ctx, key, source, skill, targets);
    if (key.startsWith('daleiyin.')) applyDaleiyinRule(ctx, key, source, skill, targets);
    if (key.startsWith('jiujie.')) applyJiujieRule(ctx, key, source, skill, targets);
    if (key.startsWith('tianyan.')) applyTianyanRule(ctx, key, source, skill, targets);
    if (key.startsWith('youdu.')) applyYouduRule(ctx, key, source, skill, targets);
  },
}
