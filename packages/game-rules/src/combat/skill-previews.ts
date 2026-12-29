import { combatStatusTerm, combatTerm } from '@daoyou/game-content/combat/terms';
import { effectiveAttrs, statusesOf } from '@daoyou/combat-core/units';
import { readMemory } from '@daoyou/combat-core/memory';
import { passiveIds, passiveSkills, queueCapacity, resourceBalance, resourceOf, resourceQueue, skillOf } from '@daoyou/combat-core';
import { sampleCountParameters, skillLevelOf, strikeCoefficient } from '@daoyou/combat-core/expr';
import { skillReadModel } from '@daoyou/combat-core/read-model';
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
  tianyanElementOf, tianyanMarkId, tianyanMarkOf, tianyanNodePassive, tianyanReactionOf,
} from '@daoyou/game-content/sects/tianyan';
import type {
  CombatV6CommandOptionsView,
  CombatV6SkillPreview,
} from '@daoyou/game-domain/combat';
import { tianyanAttack, tianyanFollowUp, tianyanSpellValues, tianyanUltimateHeal } from './tianyan-estimates.js';
import { observeAutoBattle } from './auto-observation.js';
import { WUXIANG_RESOURCE_ID, WUXIANG_SKILL_ID } from '@daoyou/game-content/sects/wuxiang';
import { BAILU_SKILL_ID, BAILU_V6_ID } from '@daoyou/game-content/sects/bailu';
import { WANQIAO_SKILL_ID, WANQIAO_V6_ID } from '@daoyou/game-content/sects/wanqiao';

import { JIUJIE_SKILL_ID } from '@daoyou/game-content/sects/jiujie';
import { selfSpellWardProfile } from './barrier-estimates.js';
import { formatPercentValue, formatRatioPercent } from '../presentation/numbers.js';

type SkillReadModel = ReturnType<typeof skillReadModel>;

const percent = (ratio: number) => formatRatioPercent(ratio, 1);

function spellGroupPreview(actor: Unit, skill: SkillDef, model: SkillReadModel, option: CombatV6SkillCommandOption,
  statuses: ReadonlyMap<string, StatusDef>): CombatV6SkillPreview | undefined {
  const hit = model.commandGroupSpell;
  if (option.targetCount < 1 || model.targeting.side !== 'enemy' || !hit ||
      hit.formulaTargets !== 1 || Array.isArray(hit.coeff) || hit.postSplashPower === undefined) return;
  const env = { source: actor, skillLevel: skillLevelOf(actor, skill.id), targets: option.targetCount };
  const counts = Array.from({ length: option.targetCount }, (_, index) => index + 1);
  const factors = counts.map(targets => percent(strikeCoefficient(hit.coeff, 0, { ...env, targets })));
  const postSplashPower = model.number(hit.postSplashPower, env);
  const names = model.list(hit.afterStrike).all('applyStatus').flatMap(effect => {
    if (!effect.when?.targetStanding) return [];
    const status = statuses.get(effect.statusId);
    if (!status) return [];
    return [combatStatusTerm(status.id) ? `[[${status.id}]]` : status.name];
  });
  const followUp = names.length ? `命中存活目标附${names.join('、')}。` : '';
  return { effects: [`锁定${counts.join('／')}个目标时，法攻差和心法附伤按${factors.join('／')}结算，之后额外加${postSplashPower}点。${followUp}`] };
}

function fixedDamagePreview(actor: Unit, skill: SkillDef, model: SkillReadModel): CombatV6SkillPreview | undefined {
  const effects = model.action.all('strike').flatMap(effect => {
    if (effect.kind !== 'fixed' || !effect.targetHpFraction) return [];
    const { cap, basis, ratio } = effect.targetHpFraction;
    const limit = cap === undefined ? '' :
      `，最多${model.number(cap, { source: actor, skillLevel: skillLevelOf(actor, skill.id), targets: 1 })}`;
    return [`[[固定伤害]]取目标${basis === 'max' ? '最大' : '当前'}气血的${percent(ratio)}${limit}${effect.cannotKill ? '，最低留1点气血' : ''}。`];
  });
  return effects.length ? { effects } : undefined;
}

function previewGuanghan(actor: Unit, skill: SkillDef, model: SkillReadModel, option: CombatV6SkillCommandOption,
  state: BattleState, skills: ReadonlyMap<string, SkillDef>): CombatV6SkillPreview {
  const phases = ['[[新月]]', '[[上弦月]]', '[[满月]]', '[[下弦月]]'];
  const phase = statusesOf(actor).find(s => s.kind === 'guanghan.status.phase');
  const current = Math.max(0, ['new', 'waxing', 'full', 'waning'].findIndex(key => phase?.id === 'guanghan.status.' + key));
  const next = skill.id === 'guanghan.skill.step' ? 0 : (current + 1) % phases.length;
  const effects = [`${phases[current]} → ${phases[next]}`];
  const env = { source: actor, state, skills, skillLevel: skillLevelOf(actor, skill.id), targets: option.targetCount };
  const strike = model.action.first('strike');
  if (strike?.kind === 'physical' && strike.resultFactor !== undefined)
    effects.push(`当前[[月相]]的[[物理伤害]]倍率${percent(model.number(strike.resultFactor, env))}。`);
  if (skill.id === 'guanghan.skill.radiance') {
    const rolls = (skill.targeting.extraTargetRolls ?? []).map(roll => model.number(roll, env));
    effects.push(`基础对至多3个目标造成[[物理伤害]]。[[桂花醉]]${percent(rolls[0])}、[[沧海明月]]${percent(rolls[1])}各追加1个目标，独立判定。`);
  }
  if (skill.id === 'guanghan.skill.glory')
    effects.push(`对至多${option.targetCount}个目标造成[[物理伤害]]，命中后各有${10+ Math.floor(env.skillLevel / 20)}%概率尝试[[月凝]]。下回合[[调息]]。`);
  if (skill.id === 'guanghan.skill.freeze') {
    const ice = model.action.first('applyStatus');
    const barrier = ice?.afterApplied?.find(effect => effect.type === 'applyBarrier');
    if (ice && barrier) effects.push(`基础[[封印]]命中率${model.number(ice.sealBase, env)}%，最多封存${model.number(barrier.power, env)}点气血，至少留1点。攻击消冰，[[治疗]]化冰。`);
  }
  if (skill.id === 'guanghan.skill.step') {
    const speed = effectiveAttrs(actor, statusesOf(actor).filter(s => s.id !== 'guanghan.status.step')).speed;
    const lost = Math.floor(speed * 0.2);
    const bonus = passiveIds(actor).includes('guanghan.passive.armor') ? Math.floor(lost / 2) : 0;
    effects.push(`5回合内速度−${lost}，物防+${Math.min(8 * actor.level, 2 * lost) + bonus}。`);
  }
  return { effects };
}

function previewWuxiang(actor: Unit, skill: SkillDef, model: SkillReadModel, option: CombatV6SkillCommandOption,
  statuses: ReadonlyMap<string, StatusDef>, skills: ReadonlyMap<string, SkillDef>, state: BattleState): CombatV6SkillPreview {
  const queue = resourceOf(actor, WUXIANG_RESOURCE_ID.Still);
  const still = resourceBalance(queue);
  const fierce = resourceBalance(resourceOf(actor, WUXIANG_RESOURCE_ID.Fierce));
  const spell = model.action.first('strike', effect => effect.kind === 'spell');
  const env = { source: actor, skillLevel: skillLevelOf(actor, skill.id), targets: option.targetCount };
  const hits = Math.max(1, Math.floor(model.number(spell?.hits ?? 1, env)));
  const seal = model.resolution.first('applyStatus', effect => effect.hit === 'seal');
  const iceChance = model.number(seal?.sealBase, {
    ...env, state, target: actor, nativeSpell: { impacts: { [actor.id]: { spellHits: hits, amount: 0 } } },
  });
  const effects: string[] = [];
  switch (skill.id) {
    case WUXIANG_SKILL_ID.Pierce:
    case WUXIANG_SKILL_ID.Strike: {
      const fierceCast = skill.id === WUXIANG_SKILL_ID.Strike;
      const append = model.resolution.first('modifyResourceQueue', effect => effect.operation === 'append' && !!effect.chance);
      const extra = append && still + fierce + 1 < (queue?.max ?? 0)
        ? model.number(append.chance?.rate, env) : 0;
      effects.push(fierceCast ? `对[[首目标]]造成${hits}段[[法术伤害]]。` : `对至多${option.targetCount}名敌人造成[[法术伤害]]。`);
      effects.push(`蓄1枚${fierceCast ? '[[烈念]]' : '[[寂念]]'}。${extra ? `还有空位时，额外蓄念概率${percent(extra)}。` : ''}`);
      if (fierceCast) effects.push(`全部命中有效时，[[冰封]]基础概率${formatPercentValue(iceChance)}。`);
      break;
    }
    case WUXIANG_SKILL_ID.Stars: {
      effects.push(`消耗${still}枚[[寂念]]，对至多${option.targetCount}名敌人造成[[法术伤害]]。`);
      const branch = model.resolution.first('randomBranch', effect =>
        !!model.list(effect.successEffects).first('applyStatus', child => child.statusId === 'wuxiang.status.fire_mark'));
      const impact = { ...env, target: actor, nativeSpell: { impacts: { [actor.id]: { spellHits: 0, amount: 1 } } } };
      if (branch && model.number(branch.when?.expression ?? 1, impact))
        effects.push(`[[首目标]]受到有效伤害且存活时，有${percent(model.number(branch.chance, impact))}概率留下[[火纹]]。`);
      break;
    }
    case WUXIANG_SKILL_ID.Burn:
      effects.push(`消耗${fierce}枚[[烈念]]，对[[首目标]]造成至多${hits}段[[法术伤害]]。`);
      effects.push(`全部命中有效时，[[冰封]]基础概率${formatPercentValue(iceChance)}。`);
      break;
    case WUXIANG_SKILL_ID.Ward: {
      const application = model.action.first('applyStatus');
      const ward = application ? statuses.get(application.statusId) : undefined;
      const barrier = model.list(application?.afterApplied).first('applyBarrier');
      if (barrier && ward) effects.push(`基础[[护盾]]${model.number(barrier.power, env)}点，持续${model.number(barrier.duration, env)}回合。物伤减免${percent(1 - model.number(ward.damageTakenSnapshot?.physical ?? 1, env))}，法伤减免${percent(1 - model.number(ward.damageTakenSnapshot?.spell ?? 1, env))}。`);
      if (passiveIds(actor).includes('wuxiang.passive.compassion.rescue')) effects.push('用于气血低于40%的其他人物时，盾量提高10%。');
      break;
    }
    case WUXIANG_SKILL_ID.Open: {
      const application = model.action.first('applyStatus');
      const status = application && statuses.get(application.statusId);
      if (!status || !application) break;
      const duration = model.number(application.duration, { ...env, state, target: actor });
      const before = { ...actor, effectInstances: actor.effectInstances.filter(instance =>
        !('status' in instance && instance.status.kind === status.kind)) };
      const after: Unit = { ...before, effectInstances: [...before.effectInstances, { status: {
        id: status.id, kind: status.kind, remainingRounds: duration, sourceId: actor.id, appliedRound: state.round,
        stacks: 1, speedMod: 0, attrMods: {}, damageTakenPhysical: 1, damageTakenSpell: 1, healTaken: 1, healDealt: 1,
      } }] };
      const definition = passiveSkills(skills, actor).flatMap(passive => passive.resourceQueues ?? [])
        .find(queue => queue.resourceIds.includes(WUXIANG_RESOURCE_ID.Still));
      const queue = definition && resourceQueue(skills, actor, definition.id);
      if (queue) effects.push(`未来${duration}回合[[心念]]上限为${queueCapacity(queue, { ...env, state, source: after })}。`);
      const pierce = skillOf(skills, actor, WUXIANG_SKILL_ID.Pierce);
      const ignore = pierce && skillReadModel(pierce).action.first('strike', effect => effect.kind === 'spell');
      if (pierce && ignore?.kind === 'spell') {
        const strikeEnv = { ...env, state, skillLevel: skillLevelOf(actor, pierce.id) };
        const increase = model.number(ignore.defenseIgnore, { ...strikeEnv, source: after }) -
          model.number(ignore.defenseIgnore, { ...strikeEnv, source: before });
        if (increase > 0) effects.push(`[[斩业火]]额外忽视${percent(increase)}法防。`);
      }
      break;
    }
    case WUXIANG_SKILL_ID.Overload: {
      const sample = model.action.first('sampleCount');
      if (sample) {
        const { total, chance } = sampleCountParameters(sample, env);
        effects.push(`随机结成${total}枚临时[[心念]]，每枚有${percent(chance)}概率为[[寂念]]。每枚[[心念]]造成[[法术伤害]]，[[烈念]]集中攻击[[首目标]]。`);
      }
      break;
    }
  }
  return { effects };
}

function previewBailu(actor: Unit, skill: SkillDef, model: SkillReadModel, option: CombatV6SkillCommandOption, statuses: ReadonlyMap<string, StatusDef>): CombatV6SkillPreview | undefined {
  const level = skillLevelOf(actor, skill.id);
  switch (skill.id) {
    case BAILU_SKILL_ID.Zhuxie: {
      const group = model.action.first('withTargets');
      const styles = model.list(group?.effects).first('chooseEffects');
      const attack = model.list(styles?.choices[0]?.effects).first('strike', effect => effect.kind === 'spell');
      const aimed = model.list(attack?.afterAttack).first('withTargets');
      const seal = model.list(aimed?.effects).first('randomBranch');
      if (!seal) return;
      const chance = (lowHp: boolean, shocked = false) => model.number(seal.chance, {
        source: actor, skillLevel: level, targets: option.targetCount,
        targetGroupValues: { lowHp: Number(lowHp), maxHp: 100 },
        attackOutcome: { hitCount: 1, defeatCount: 0, primaryHit: true, primaryDefeated: false,
          primaryHpDamage: shocked ? 21 : 0, hitTargetIds: [] },
      });
      const base = chance(false);
      const low = chance(true);
      const effects = [`对至多${option.targetCount}名敌人造成[[法术伤害]]。[[首目标]]附加[[失魂]]的基础概率为${percent(base)}。`];
      if (low > base) effects.push(`[[首目标]]受击前气血高于50%时，伤害提高30%。低于50%时，[[失魂]]概率为${percent(low)}。`);
      const shock = chance(false, true);
      if (shock > base) {
        effects.push(low > base
          ? `[[首目标]]实际扣血超过气血上限的20%时，[[失魂]]概率为${percent(shock)}，受击前气血低于50%时为${percent(chance(true, true))}。`
          : `[[首目标]]实际扣血超过气血上限的20%时，[[失魂]]概率为${percent(shock)}。`);
      }
      return { effects };
    }
    case BAILU_SKILL_ID.Shihun:
      return { effects: [`物理防御降低当前有效物防的25%加${level}点，最多降至0。`] };
    case BAILU_SKILL_ID.Dingshen:
      return { effects: [`下回合[[封印]]命中率减${formatPercentValue(passiveIds(actor).includes('bailu.passive.edict.steady') ? 15 : 20)}。`] };
    case BAILU_SKILL_ID.Jinsheng: {
      const sample = model.action.first('sampleEffects');
      const attempt = model.list(sample?.choices[0]).first('applyStatus');
      if (!attempt) return;
      const factor = model.number(attempt.chanceFactor ?? 1, { source: actor, skillLevel: level, targets: option.targetCount });
      return { effects: [`[[首目标]]必中，[[副目标]]按对应[[封印]]命中率的${percent(factor)}判定。施放后[[休息]]1回合。`] };
    }
    case BAILU_SKILL_ID.Qingxin: {
      const status = model.action.first('applyStatus');
      const shield = model.action.first('applyBarrier');
      if (!status || !shield) return;
      const resistance = statuses.get(status.statusId)?.modifiers?.find(modifier => modifier.sealResistanceAdd !== undefined)?.sealResistanceAdd;
      const env = { source: actor, target: actor, skillLevel: level, targets: 1 };
      return { effects: [`解除自身可[[驱散]]的异常。被封概率减${percent(model.number(resistance, env))}，持续${model.number(status.duration, env)}回合。基础[[护盾]]${model.number(shield.power, env)}点，持续${model.number(shield.duration, env)}回合。`] };
    }
    default:
      return;
  }
}

function previewWanqiao(actor: Unit, skill: SkillDef, model: SkillReadModel, option: CombatV6SkillCommandOption, state: BattleState): CombatV6SkillPreview | undefined {
  const env = { source: actor, skillLevel: skillLevelOf(actor, skill.id), targets: option.targetCount, state };
  switch (skill.id) {
    case WANQIAO_SKILL_ID.Flow:
    case WANQIAO_SKILL_ID.Wind: {
      const attr = skill.id === WANQIAO_SKILL_ID.Flow ? '速度' : '物攻';
      const allyBuff = model.action.first('applyStatus', effect => !effect.self);
      const selfBuff = model.action.first('applyStatus', effect => !!effect.self);
      if (!allyBuff || !selfBuff) return;
      return { effects: state.units.filter(unit => unit.side === actor.side && option.selectableTargetIds.includes(unit.id)).map(ally => {
        const allyEnv = { ...env, target: ally, primaryTarget: ally, targets: 1 };
        return `${ally.name}${attr}+${model.number(allyBuff.applicationLevel, allyEnv)}，自身法攻+${model.number(selfBuff.applicationLevel, { ...allyEnv, target: actor })}，持续${model.number(allyBuff.duration, allyEnv)}回合。`;
      }) };
    }
    case WANQIAO_SKILL_ID.Refill:
      return option.costs.hp < actor.attrs.hp
        ? { effects: [`按当前消耗，施放后剩余${actor.attrs.hp - option.costs.hp}点气血。`] }
        : { effects: ['支付后须至少剩余1点气血。'] };
    case WANQIAO_SKILL_ID.Chorus: {
      if (!option.costs.mpRange || !model.number(skill.requirement ?? 1, env)) return;
      return { effects: [
        `[[清音远度]]有${percent(model.number(model.targeting.extraChance ?? 1, env))}概率额外攻击1名敌人。法力达到${option.costs.mpRange[1]}才判定额外目标。`,
      ] };
    }
    case WANQIAO_SKILL_ID.Resonate:
    case WANQIAO_SKILL_ID.Ultimate:
      return passiveIds(actor).includes('wanqiao.passive.subtlety.cloud_break')
        ? { effects: ['[[一啸穿云]]使[[溢伤]]提高20%，施放后有20%概率免于[[调息]]。'] }
        : undefined;
    default:
      return;
  }
}

function previewTianyan(actor: Unit, skill: SkillDef, model: SkillReadModel, option: CombatV6SkillCommandOption,
  state: BattleState, statusDefs: Map<string, StatusDef>, skills: ReadonlyMap<string, SkillDef>): CombatV6SkillPreview {
  const { round } = state;
  const mark = tianyanMarkOf(actor);
  const currentMark = mark && statusDefs.get(tianyanMarkId(mark))?.name;
  const effects: string[] = [];
  const element = tianyanElementOf(skill.id);
  if (skill.id === TIANYAN_SKILL_ID.Ultimate) {
    const attack = tianyanAttack(actor, skill, model, round, statusDefs);
    const heal = attack && tianyanUltimateHeal(actor, skill, model.list(attack.afterAttack).first('heal'));
    if (heal) effects.push(`[[相生]]：对至多${option.targetCount}名敌人造成[[法术伤害]]，命中后立即[[治疗]]至多${heal.count}名伤员，每人基础恢复${heal.amount}点气血。`);
    else if (attack) {
      const ignore = model.number(attack.defenseIgnore, { source: actor, skillLevel: skillLevelOf(actor, skill.id), targets: option.targetCount });
      effects.push(`[[相克]]：只对[[首目标]]造成[[法术伤害]]，忽视${percent(ignore)}法防并额外损毁[[护盾]]。`);
    } else effects.push('上回合须以普通五行神通成功[[相生]]或[[相克]]。');
    if (attack) effects.push('施放后[[休息]]1回合。');
    return { currentMark, effects };
  }
  if (!element) return { currentMark, effects };
  const reaction = tianyanReactionOf(actor, element);
  if (reaction) {
    const attack = tianyanAttack(actor, skill, model, round, statusDefs);
    const target = state.units.find(unit => option.selectableTargetIds.includes(unit.id));
    const env = { source: actor, target, actionTargetIds: target ? [target.id] : [], state,
      skillLevel: skillLevelOf(actor, skill.id), targets: option.targetCount, statusDefs };
    const followUp = attack && tianyanFollowUp(model, attack, env);
    if (attack && reaction.name === '淬锋')
      effects.push(`本次天锋忽视目标${percent(tianyanSpellValues(model, attack, env).ignore)}法防。`);
    else if (attack && reaction.name === '蒸腾') {
      const primary = tianyanSpellValues(model, attack, env).result - 1;
      const secondary = tianyanSpellValues(model, attack, { ...env, actionTargetIds: [] }).result - 1;
      effects.push(`本击对[[首目标]]增伤${percent(primary)}。${option.targetCount > 1 ? `对[[副目标]]增伤${percent(secondary)}。` : ''}`);
    } else if (attack && reaction.name === '滋荣') {
      const group = model.list(attack.afterAttack).first('withTargets');
      const heal = model.list(group?.effects).first('applyStatus', effect => !!statusDefs.get(effect.statusId)?.periodicHeal);
      if (heal) effects.push(`有效命中后，为气血比例最低的可[[治疗]]友方附上持续${model.number(heal.duration, env)}回合的恢复。`);
    } else {
      const detail = combatTerm(reaction.name)?.description;
      if (detail) {
        if (reaction.name === '截流') {
          const replacement = passiveSkills(skills, actor).find(entry => entry.id === tianyanNodePassive('heavy_weaken'));
          effects.push(replacement?.description ?? `[[首目标]]被命中且存活时，尝试施加[[截流]]。${detail}`);
        } else if (reaction.name === '裂土') effects.push(`首目标被命中且存活时，${detail}`);
        else if (reaction.name === '熔锋') effects.push(`目标被命中且存活时，${detail}`);
        else effects.push(detail);
      }
    }
    if (attack && reaction.name === '裂土') {
      const bonus = tianyanSpellValues(model, attack, env).result - 1;
      if (bonus > 0) effects.push(`本击对[[首目标]]增伤${percent(bonus)}。`);
    }
    if (followUp) effects.push(`[[连生]]命中后，若[[首目标]]仍存活，追加1段系数为${percent(followUp.coeff)}的[[法术伤害]]。`);
    else if (reaction.kind === 'generate' && readMemory(actor, TIANYAN_FACT.Generate) === round - 1)
      effects.push('有效命中可完成[[连生]]。');
  }
  if (element === 'fire' && reaction?.kind === 'generate' && option.targetCount >= 3)
    effects.push('下回合若[[战意]]充足，可用[[五气归元]]对至多5名敌人造成[[法术伤害]]并立即[[治疗]]伤员，随后[[休息]]1回合。');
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
    return skill ? [{ skill, option, model: skillReadModel(skill) }] : [];
  });
  const statusDefs = new Map(statuses.map((status) => [status.id, status]));
  const wards = new Map(definitions.map(({ skill }) => [skill.id, selfSpellWardProfile(actor, skill, statusDefs)]));
  if (!definitions.some(({ skill, model }) => wards.get(skill.id) ||
    [TIANYAN_V6_ID, 'guanghan', 'wuxiang', BAILU_V6_ID, WANQIAO_V6_ID].some(school => school === skill.school) ||
    skill.id === JIUJIE_SKILL_ID.ThunderPrison ||
    model.action.first('strike', effect => effect.kind === 'fixed' && !!effect.targetHpFraction) ||
    model.commandGroupSpell?.postSplashPower !== undefined)) return options;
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
    definitions.flatMap(({ skill, option, model }): [string, CombatV6SkillPreview][] => {
      const fixed = fixedDamagePreview(actor, skill, model);
      if (fixed) return [[option.skillId, fixed]];
      const groupSpell = spellGroupPreview(actor, skill, model, option, statusDefs);
      if (groupSpell) return [[option.skillId, groupSpell]];
      const ward = wards.get(skill.id);
      if (ward) {
        const effects = [`获得持续${ward.duration}回合的${ward.amount}点法术[[护盾]]。`];
        return [[option.skillId, { effects }]];
      }
      if (skill.id === JIUJIE_SKILL_ID.ThunderPrison)
        return [[option.skillId, { effects: [`指定[[首目标]]后，基础上限为${option.targetCount}名敌人。`] }]];
      if (skill.school === 'guanghan') return [[option.skillId, previewGuanghan(actor, skill, model, option, previewState, skills)]];
      if (skill?.school === 'wuxiang') return [[option.skillId, previewWuxiang(actor, skill, model, option, statusDefs, skills, previewState)]];
      if (skill?.school === BAILU_V6_ID) {
        const preview = previewBailu(actor, skill, model, option, statusDefs);
        return preview ? [[option.skillId, preview]] : [];
      }
      if (skill?.school === WANQIAO_V6_ID) {
        const preview = previewWanqiao(actor, skill, model, option, previewState);
        return preview ? [[option.skillId, preview]] : [];
      }
      if (skill?.school !== TIANYAN_V6_ID) return [];
      return [
        [
          option.skillId,
          previewTianyan(actor, skill, model, option, previewState, statusDefs, skills),
        ],
      ];
    }),
  );
  return { ...options, skillPreviews };
}
