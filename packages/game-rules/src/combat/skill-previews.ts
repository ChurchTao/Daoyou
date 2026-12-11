import { selectEffectBranch, skillOf } from '@daoyou/combat-core';
import { evalExpr, sampleCountParameters, skillLevelOf } from '@daoyou/combat-core/expr';
import type {
  BattleState,
  CombatV6CommandOptions,
  CombatV6SkillCommandOption,
  SkillDef,
  StatusDef,
  Unit,
} from '@daoyou/combat-core/types';
import {
  TIANYAN_FACT, TIANYAN_SKILL_ID, TIANYAN_V6_ID,
  tianyanElementOf, tianyanMarkId, tianyanMarkOf, tianyanReactionOf,
} from '@daoyou/game-content/sects/tianyan';
import type {
  CombatV6CommandOptionsView,
  CombatV6SkillPreview,
} from '@daoyou/game-domain/combat';
import { tianyanAttack, tianyanUltimateHeal } from './tianyan-estimates.js';
import { observeAutoBattle } from './auto-observation.js';
import { WUXIANG_RESOURCE_ID, WUXIANG_SKILL_ID } from '@daoyou/game-content/sects/wuxiang';
import { BAILU_SKILL_ID, BAILU_V6_ID } from '@daoyou/game-content/sects/bailu';
import { WANQIAO_SKILL_ID, WANQIAO_V6_ID } from '@daoyou/game-content/sects/wanqiao';

import { JIUJIE_SKILL_ID, JIUJIE_V6_ID } from '@daoyou/game-content/sects/jiujie';
import { jiujieSlashIgnorePercent, jiujieSweepFactors } from './jiujie-estimates.js';
import { selfSpellWardProfile } from './barrier-estimates.js';
import { commandGroupSpell, spellGroupParameters } from './spell-group.js';
import { formatPercentValue, formatRatioPercent } from '../presentation/numbers.js';

function previewJiujie(actor: Unit, skill: SkillDef, option: CombatV6SkillCommandOption,
  state: BattleState, statusDefs: ReadonlyMap<string, StatusDef>): CombatV6SkillPreview {
  const level = skillLevelOf(actor, skill.id);
  const env = { source: actor, skillLevel: level, targets: option.targetCount, state };
  const group = skill.effects.find(effect => effect.type === 'withTargets');
  const branch = (group?.effects ?? skill.effects).find(effect => effect.type === 'chooseEffects');
  const effects: string[] = [];
  switch (skill.id) {
    case JIUJIE_SKILL_ID.ThunderSlash:
      effects.push(`忽视 ${formatPercentValue(jiujieSlashIgnorePercent(actor, skill))} 物防，心法附伤 +${level}。`);
      break;
    case JIUJIE_SKILL_ID.Sweep: {
      const factors = jiujieSweepFactors(actor, skill);
      if (factors) effects.push(`按各自物理基准的 ${percent(factors.main)}／${percent(factors.second)}／${percent(factors.third)} 结算。若首击击倒原选主目标，两个副目标均按 ${percent(factors.afterDefeat)} 结算。每个目标的心法附伤 +${level}。`);
      break;
    }
    case JIUJIE_SKILL_ID.Absorb: {
      const strike = branch?.choices.flatMap(choice => choice.effects).find(effect => (effect.type === 'strike' && effect.kind === 'spell') && effect.beforeImpact?.dispel);
      if ((strike?.type !== 'strike' || strike.kind !== 'spell') || !strike.beforeImpact?.dispel) break;
      const increase = percent(evalExpr(strike.resultFactor ?? 1, env) - 1);
      effects.push(`心法附伤 +${evalExpr(strike.power, env)}。收印先驱散至多 ${strike.beforeImpact.dispel.maxCount} 项普通增益，本击伤害提高 ${increase}。`);
      break;
    }
    case JIUJIE_SKILL_ID.Tribulation:
      effects.push(option.costs.barrier
        ? '施放时消耗整层天罡护体。若下令时锁定的护盾失效，渡劫取消。'
        : `本次施放需支付 ${option.costs.hp} 点气血。`);
      if (branch) {
        const strike = selectEffectBranch({ state, statusDefs }, actor, skill, branch, undefined, env)?.effects
          .find(effect => (effect.type === 'strike' && effect.kind === 'physical') || (effect.type === 'strike' && effect.kind === 'spell'));
        if (!strike) break;
        const targetGroupIds = Array.from({ length: option.targetCount }, (_, index) => String(index));
        const factors = targetGroupIds.map(id => percent(evalExpr(strike.resultFactor ?? 1,
          { ...env, targetGroupIds, target: { ...actor, id } })));
        const spell = (strike.type === 'strike' && strike.kind === 'spell');
        effects.push(`以${spell ? '三目标万钧雷狱' : '飞霆的单人'}为基准，依序造成 ${factors.join('／')} ${spell ? '法术' : '物理'}伤害。`);
      }
      break;
  }
  return { effects };
}

const percent = (ratio: number) => formatRatioPercent(ratio, 1);

function spellGroupPreview(actor: Unit, skill: SkillDef, option: CombatV6SkillCommandOption,
  statuses: ReadonlyMap<string, StatusDef>): CombatV6SkillPreview | undefined {
  const hit = commandGroupSpell(skill);
  if (option.targetCount < 1 || skill.targeting.side !== 'enemy' || !hit ||
      hit.formulaTargets !== 1 || Array.isArray(hit.coeff) || hit.postSplashPower === undefined) return;
  const env = { source: actor, skillLevel: skillLevelOf(actor, skill.id), targets: option.targetCount };
  const counts = Array.from({ length: option.targetCount }, (_, index) => index + 1);
  const factors = counts.map(targets => percent(spellGroupParameters(hit, { ...env, targets }).coefficient));
  const { postSplashPower } = spellGroupParameters(hit, env);
  const names = (hit.afterStrike ?? []).flatMap(effect => {
    if (effect.type !== 'applyStatus' || !effect.when?.targetStanding) return [];
    const status = statuses.get(effect.statusId);
    return status ? [status.name] : [];
  });
  const followUp = names.length ? `命中存活目标附${names.join('、')}。` : '';
  return { effects: [`锁定 ${counts.join('／')} 名目标时，法攻差和心法附伤按 ${factors.join('／')} 结算，之后额外加 ${postSplashPower} 点。${followUp}`] };
}

function fixedDamagePreview(actor: Unit, skill: SkillDef): CombatV6SkillPreview | undefined {
  const effects = skill.effects.flatMap(effect => {
    if ((effect.type !== 'strike' || effect.kind !== 'fixed') || !effect.targetHpFraction) return [];
    const { cap, basis, ratio } = effect.targetHpFraction;
    const limit = cap === undefined ? '' :
      `，最多 ${evalExpr(cap, { source: actor, skillLevel: skillLevelOf(actor, skill.id), targets: 1 })}`;
    return [`固定伤害取目标${basis === 'max' ? '最大' : '当前'}气血的 ${percent(ratio)}${limit}${effect.cannotKill ? '，最低留 1 点气血' : ''}。`];
  });
  return effects.length ? { effects } : undefined;
}

function previewWuxiang(actor: Unit, skill: SkillDef, option: CombatV6SkillCommandOption, statuses: ReadonlyMap<string, StatusDef>): CombatV6SkillPreview {
  const queue = actor.resources.find(resource => resource.id === WUXIANG_RESOURCE_ID.Still);
  const still = queue?.current ?? 0;
  const fierce = actor.resources.find(resource => resource.id === WUXIANG_RESOURCE_ID.Fierce)?.current ?? 0;
  const spell = skill.effects.find(effect => (effect.type === 'strike' && effect.kind === 'spell'));
  const env = { source: actor, skillLevel: skillLevelOf(actor, skill.id), targets: option.targetCount };
  const hits = Math.max(1, Math.floor(evalExpr((spell?.type === 'strike' && spell.kind === 'spell') ? spell.hits ?? 1 : 1, env)));
  const seal = skill.resolutionEffects?.find(effect => effect.type === 'applyStatus' && effect.hit === 'seal');
  const iceChance = evalExpr(seal?.type === 'applyStatus' ? seal.sealBase : undefined, {
    ...env, target: actor, nativeSpell: { impacts: { [actor.id]: { spellHits: hits, amount: 0 } } },
  });
  const effects: string[] = [];
  switch (skill.id) {
    case WUXIANG_SKILL_ID.Pierce:
    case WUXIANG_SKILL_ID.Strike: {
      const fierceCast = skill.id === WUXIANG_SKILL_ID.Strike;
      const append = skill.resolutionEffects?.find(effect => effect.type === 'modifyResourceQueue' &&
        effect.operation === 'append' && effect.chance);
      const extra = append?.type === 'modifyResourceQueue' && still + fierce + 1 < (queue?.max ?? 0)
        ? evalExpr(append.chance?.rate, env) : 0;
      effects.push(fierceCast ? `对首目标造成 ${hits} 段法术伤害。` : `法术攻击至多 ${option.targetCount} 名敌人。`);
      effects.push(`蓄 1 枚${fierceCast ? '烈念' : '寂念'}。${extra ? `还有空位时，额外蓄念概率 ${percent(extra)}。` : ''}`);
      if (fierceCast) effects.push(`全部命中有效时，冰封基础概率 ${formatPercentValue(iceChance)}。`);
      break;
    }
    case WUXIANG_SKILL_ID.Stars: {
      effects.push(`消耗 ${still} 枚寂念，法术攻击至多 ${option.targetCount} 名敌人。`);
      const branch = skill.resolutionEffects?.find(effect => effect.type === 'randomBranch' &&
        effect.successEffects.some(child => child.type === 'applyStatus' && child.statusId === 'wuxiang.status.fire_mark'));
      const impact = { ...env, target: actor, nativeSpell: { impacts: { [actor.id]: { spellHits: 0, amount: 1 } } } };
      if (branch?.type === 'randomBranch' && evalExpr(branch.when?.expression ?? 1, impact))
        effects.push(`首目标受到有效伤害且存活时，有 ${percent(evalExpr(branch.chance, impact))} 概率留下火纹。`);
      break;
    }
    case WUXIANG_SKILL_ID.Burn:
      effects.push(`消耗 ${fierce} 枚烈念，对首目标造成至多 ${hits} 段法术伤害。`);
      effects.push(`全部命中有效时，冰封基础概率 ${formatPercentValue(iceChance)}。`);
      break;
    case WUXIANG_SKILL_ID.Ward: {
      const application = skill.effects.find(effect => effect.type === 'applyStatus');
      const ward = application?.type === 'applyStatus' ? statuses.get(application.statusId) : undefined;
      const barrier = application?.type === 'applyStatus' ? application.afterApplied?.find(effect => effect.type === 'applyBarrier') : undefined;
      if (barrier?.type === 'applyBarrier' && ward) effects.push(`基础护盾 ${evalExpr(barrier.power, env)} 点，持续 ${evalExpr(barrier.duration, env)} 回合。物伤减免 ${percent(1 - evalExpr(ward.damageTakenSnapshot?.physical ?? 1, env))}，法伤减免 ${percent(1 - evalExpr(ward.damageTakenSnapshot?.spell ?? 1, env))}。`);
      if (actor.passives.includes('wuxiang.passive.compassion.rescue')) effects.push('用于气血低于 40% 的其他人物时，盾量提高 10%。');
      break;
    }
    case WUXIANG_SKILL_ID.Open:
      effects.push('未来 7 回合心念上限为 3，主动法术额外忽视 12% 法防。');
      break;
    case WUXIANG_SKILL_ID.Overload: {
      const sample = skill.effects.find(effect => effect.type === 'sampleCount');
      if (sample) {
        const { total, chance } = sampleCountParameters(sample, env);
        effects.push(`随机结成 ${total} 枚临时心念，每枚有 ${percent(chance)} 概率为寂念。烈念集中攻击首目标。`);
      }
      break;
    }
  }
  return { effects };
}

function previewBailu(actor: Unit, skill: SkillDef, option: CombatV6SkillCommandOption, statuses: ReadonlyMap<string, StatusDef>): CombatV6SkillPreview | undefined {
  const level = skillLevelOf(actor, skill.id);
  switch (skill.id) {
    case BAILU_SKILL_ID.Zhuxie: {
      const group = skill.effects.find(effect => effect.type === 'withTargets');
      const styles = group?.effects.find(effect => effect.type === 'chooseEffects');
      const attack = styles?.choices[0]?.effects.find(effect => (effect.type === 'strike' && effect.kind === 'spell'));
      const seal = attack?.afterAttack?.find(effect => effect.type === 'withTargets')
        ?.effects.find(effect => effect.type === 'randomBranch');
      if (!seal) return;
      const chance = (lowHp: boolean, shocked = false) => evalExpr(seal.chance, {
        source: actor, skillLevel: level, targets: option.targetCount,
        targetGroupValues: { lowHp: Number(lowHp), maxHp: 100 },
        attackOutcome: { hitCount: 1, defeatCount: 0, primaryHit: true, primaryDefeated: false,
          primaryHpDamage: shocked ? 21 : 0, hitTargetIds: [] },
      });
      const base = chance(false);
      const low = chance(true);
      const effects = [`法术攻击至多 ${option.targetCount} 名敌人。首目标附加失魂的基础概率为 ${percent(base)}。`];
      if (low > base) effects.push(`首目标受击前气血高于 50% 时，伤害提高 30%。低于 50% 时，失魂概率为 ${percent(low)}。`);
      const shock = chance(false, true);
      if (shock > base) {
        effects.push(low > base
          ? `首目标实际扣血超过气血上限的 20% 时，失魂概率为 ${percent(shock)}，受击前气血低于 50% 时为 ${percent(chance(true, true))}。`
          : `首目标实际扣血超过气血上限的 20% 时，失魂概率为 ${percent(shock)}。`);
      }
      return { effects };
    }
    case BAILU_SKILL_ID.Shihun:
      return { effects: [`物理防御降低当前有效物防的 25% 加 ${level} 点，最多降至 0。`] };
    case BAILU_SKILL_ID.Dingshen:
      return { effects: [`下回合封印命中率减 ${formatPercentValue(actor.passives.includes('bailu.passive.edict.steady') ? 15 : 20)}。`] };
    case BAILU_SKILL_ID.Jinsheng: {
      const sample = skill.effects.find(effect => effect.type === 'sampleEffects');
      const attempt = sample?.choices[0]?.find(effect => effect.type === 'applyStatus');
      if (!attempt) return;
      const factor = evalExpr(attempt.chanceFactor ?? 1, { source: actor, skillLevel: level, targets: option.targetCount });
      return { effects: [`首目标必中，副目标按对应封印命中率的 ${percent(factor)} 判定。施放后休息一回合。`] };
    }
    case BAILU_SKILL_ID.Qingxin: {
      const status = skill.effects.find(effect => effect.type === 'applyStatus');
      const shield = skill.effects.find(effect => effect.type === 'applyBarrier');
      if (status?.type !== 'applyStatus' || shield?.type !== 'applyBarrier') return;
      const resistance = statuses.get(status.statusId)?.modifiers?.find(modifier => modifier.sealResistanceAdd !== undefined)?.sealResistanceAdd;
      const env = { source: actor, target: actor, skillLevel: level, targets: 1 };
      return { effects: [`解除自身可驱散的异常。被封概率减 ${percent(evalExpr(resistance, env))}，持续 ${evalExpr(status.duration, env)} 回合。基础护盾 ${evalExpr(shield.power, env)} 点，持续 ${evalExpr(shield.duration, env)} 回合。`] };
    }
    default:
      return;
  }
}

function previewWanqiao(actor: Unit, skill: SkillDef, option: CombatV6SkillCommandOption, state: BattleState): CombatV6SkillPreview | undefined {
  const env = { source: actor, skillLevel: skillLevelOf(actor, skill.id), targets: option.targetCount, state };
  switch (skill.id) {
    case WANQIAO_SKILL_ID.Flow:
    case WANQIAO_SKILL_ID.Wind: {
      const attr = skill.id === WANQIAO_SKILL_ID.Flow ? '速度' : '物攻';
      const levels = skill.effects.filter(effect => effect.type === 'applyStatus');
      const allyBuff = levels.find(effect => !effect.self);
      const selfBuff = levels.find(effect => effect.self);
      if (!allyBuff || !selfBuff) return;
      return { effects: state.units.filter(unit => unit.side === actor.side && option.selectableTargetIds.includes(unit.id)).map(ally => {
        const allyEnv = { ...env, target: ally, primaryTarget: ally, targets: 1 };
        return `${ally.name}${attr} +${evalExpr(allyBuff.applicationLevel, allyEnv)}，自身法攻 +${evalExpr(selfBuff.applicationLevel, { ...allyEnv, target: actor })}，持续 ${evalExpr(allyBuff.duration, allyEnv)} 回合。`;
      }) };
    }
    case WANQIAO_SKILL_ID.Refill:
      return option.costs.hp < actor.attrs.hp
        ? { effects: [`当前报价下施放后剩余 ${actor.attrs.hp - option.costs.hp} 点气血。`] }
        : { effects: ['支付后须至少剩余 1 点气血。'] };
    case WANQIAO_SKILL_ID.Chorus: {
      if (!option.costs.mpRange || !evalExpr(skill.requirement ?? 1, env)) return;
      return { effects: [
        `清音远度有 ${percent(evalExpr(skill.targeting.extraChance ?? 1, env))} 概率多打一名敌人。法力达到 ${option.costs.mpRange[1]} 才判定额外目标。`,
      ] };
    }
    case WANQIAO_SKILL_ID.Resonate:
    case WANQIAO_SKILL_ID.Ultimate:
      return actor.passives.includes('wanqiao.passive.subtlety.cloud_break')
        ? { effects: ['一啸穿云使溢伤提高 20%，施放后有 20% 概率免于调息。'] }
        : undefined;
    default:
      return;
  }
}

const tianyanReactionDetails: Record<string, string> = {
  燎原: '增加攻击席位，补不到额外目标时提高首目标伤害。',
  烬垒: '有效命中后，给自身和气血比例最低的一名其他友方施加物法护盾。',
  淬锋: '本次天锋忽视目标 12% 法防。',
  凝露: '有效命中后，立即为气血比例最低的伤员回血。',
  滋荣: '有效命中后，为气血比例最低的可治疗友方附上两次回血。',
  断枝: '命中首目标后，先驱散其一项普通增益，再结算伤害。',
  裂土: '首目标命中且存活时，法防降低 10%。',
  截流: '首目标命中且存活时，尝试封印神通至当回合末。',
  蒸腾: '本次攻击的直接伤害提高 18%。',
  熔锋: '对命中且存活的目标降低物攻和法攻。',
};

function previewTianyan(actor: Unit, skill: SkillDef, option: CombatV6SkillCommandOption,
  round: number, statusDefs: Map<string, StatusDef>): CombatV6SkillPreview {
  const mark = tianyanMarkOf(actor);
  const currentMark = mark && statusDefs.get(tianyanMarkId(mark))?.name;
  const effects: string[] = [];
  const element = tianyanElementOf(skill.id);
  if (skill.id === TIANYAN_SKILL_ID.Ultimate) {
    const attack = tianyanAttack(actor, skill, round, statusDefs);
    const heal = attack && tianyanUltimateHeal(actor, skill, attack);
    if (heal) effects.push(`生式：最多 ${option.targetCount} 名敌人，命中后立即治疗至多 ${heal.count} 名伤员，每人基础恢复 ${heal.amount} 点气血。`);
    else if (attack) {
      const ignore = evalExpr(attack.defenseIgnore, { source: actor, skillLevel: skillLevelOf(actor, skill.id), targets: option.targetCount });
      effects.push(`克式：只攻击首目标，忽视 ${percent(ignore)} 法防并额外损毁护盾。`);
    } else effects.push('上回合须以普通五行神通成功相生或相克。');
    if (attack) effects.push('施放后休息一回合。');
    return { currentMark, effects };
  }
  if (!element) return { currentMark, effects };
  const reaction = tianyanReactionOf(actor, element);
  if (reaction) effects.push(tianyanReactionDetails[reaction.name]);
  if (element === 'fire' && reaction?.kind === 'generate' && option.targetCount >= 3)
    effects.push('下回合若战意充足，可用五气归元攻击至多五敌并立即治疗伤员，随后休息一回合。');
  if (reaction?.kind === 'generate' && actor.combatFacts?.[TIANYAN_FACT.Generate] === round - 1)
    effects.push('有效命中可完成连生。');
  const nextMark = statusDefs.get(tianyanMarkId(element))?.name;
  return { currentMark, nextMark, reactionName: reaction?.name, effects };
}

/** Used only for command options already authorized for the requesting actor. */
export function withCombatV6SkillPreviews(
  state: BattleState,
  skillDefs: readonly SkillDef[],
  statuses: readonly StatusDef[],
  options: CombatV6CommandOptions,
): CombatV6CommandOptionsView {
  const actor = state.units.find((unit) => unit.id === options.unitId);
  if (!actor) return options;
  const skills = new Map(skillDefs.map((skill) => [skill.id, skill]));
  const definitions = options.skills.flatMap(option => {
    const skill = skillOf(skills, actor, option.resolvedSkillId ?? option.skillId);
    return skill ? [{ skill, option }] : [];
  });
  const statusDefs = new Map(statuses.map((status) => [status.id, status]));
  const wards = new Map(definitions.map(({ skill }) => [skill.id, selfSpellWardProfile(actor, skill, statusDefs)]));
  if (!definitions.some(({ skill }) => wards.get(skill.id) ||
    [TIANYAN_V6_ID, 'wuxiang', BAILU_V6_ID, WANQIAO_V6_ID, JIUJIE_V6_ID].some(school => school === skill.school) ||
    skill.effects.some(effect => (effect.type === 'strike' && effect.kind === 'fixed') && effect.targetHpFraction) ||
    commandGroupSpell(skill)?.postSplashPower !== undefined)) return options;
  // Recoverable ally HP determines the current healing share. Opponent
  // expressions only get the same redacted observation used by auto commands.
  const observation = observeAutoBattle(state, actor.id, statuses);
  const previewState = {
    ...state,
    units: [
      ...state.units.filter((unit) => unit.side === actor.side),
      ...observation.units.filter((unit) => unit.side !== actor.side),
    ],
  };
  const skillPreviews = Object.fromEntries(
    definitions.flatMap(({ skill, option }): [string, CombatV6SkillPreview][] => {
      const fixed = fixedDamagePreview(actor, skill);
      if (fixed) return [[option.skillId, fixed]];
      const groupSpell = spellGroupPreview(actor, skill, option, statusDefs);
      if (groupSpell) return [[option.skillId, groupSpell]];
      const ward = wards.get(skill.id);
      if (ward) return [[option.skillId, { effects: [`获得持续 ${ward.duration} 回合的 ${ward.amount} 点法术护盾。`] }]];
      if (skill?.school === JIUJIE_V6_ID) return [[option.skillId, previewJiujie(actor, skill, option, previewState, statusDefs)]];
      if (skill?.school === 'wuxiang') return [[option.skillId, previewWuxiang(actor, skill, option, statusDefs)]];
      if (skill?.school === BAILU_V6_ID) {
        const preview = previewBailu(actor, skill, option, statusDefs);
        return preview ? [[option.skillId, preview]] : [];
      }
      if (skill?.school === WANQIAO_V6_ID) {
        const preview = previewWanqiao(actor, skill, option, previewState);
        return preview ? [[option.skillId, preview]] : [];
      }
      if (skill?.school !== TIANYAN_V6_ID) return [];
      return [
        [
          option.skillId,
          previewTianyan(actor, skill, option, state.round, statusDefs),
        ],
      ];
    }),
  );
  return { ...options, skillPreviews };
}
