import { describeSeal } from './seal-description.js';
import {
  effectiveAttrs,
  injuredAllyTargets,
  isStanding,
  selectableAllyTargets,
  skillOf,
} from '@daoyou/combat-core';
import { evalExpr, skillLevelOf } from '@daoyou/combat-core/expr';
import type {
  BattleState,
  CombatV6CommandOptions,
  CombatV6SkillCommandOption,
  EffectWhen,
  Expr,
  ExprEnv,
  SkillDef,
  SkillEffect,
  StatusDef,
  Unit,
} from '@daoyou/combat-core/types';
import { matchesWhen } from '@daoyou/combat-core/when';
import {
  TIANYAN_CHAOS_READY,
  TIANYAN_DOUBLE_READY_ROUND,
  TIANYAN_HARMONY,
  TIANYAN_MARK_KIND,
  tianyanLitMarkIds,
  TIANYAN_V6_ID,
} from '@daoyou/game-content/sects/tianyan';
import type {
  CombatV6CommandOptionsView,
  CombatV6SkillPreview,
} from '@daoyou/game-domain/combat';
import { formatRatioPercent } from '../presentation/numbers.js';
import { observeAutoBattle } from './auto-observation.js';
import { pvpRecoveryMultiplier } from './pvp.js';
import { WUXIANG_RESOURCE_ID, WUXIANG_SKILL_ID } from '@daoyou/game-content/sects/wuxiang';
import { wuxiangExtraThoughtChance, wuxiangIceBasePercent, wuxiangUltimateAllocation, wuxiangWardValues } from './daoyou/wuxiang.js';
import { BAILU_SKILL_ID, BAILU_V6_ID } from '@daoyou/game-content/sects/bailu';
import { bailuBellSealFactor, bailuGroupSealChance } from './daoyou/bailu.js';
import { WANQIAO_RESOURCE_ID, WANQIAO_SKILL_ID, WANQIAO_V6_ID } from '@daoyou/game-content/sects/wanqiao';
import { wanqiaoSupportValues } from './daoyou/wanqiao.js';

import { JIUJIE_SKILL_ID, JIUJIE_V6_ID } from '@daoyou/game-content/sects/jiujie';
import { jiujieWardAmount } from './daoyou/jiujie.js';

function previewJiujie(actor: Unit, skill: SkillDef, option: CombatV6SkillCommandOption): CombatV6SkillPreview {
  const level = skillLevelOf(actor, skill.id);
  const effects: string[] = [];
  switch (skill.id) {
    case JIUJIE_SKILL_ID.ThunderSlash:
      effects.push(`忽视 ${level < 30 ? 6 : 10}% 物防，心法附伤 +${level}。`);
      break;
    case JIUJIE_SKILL_ID.Sweep: {
      const breakthrough = actor.passives.includes('jiujie.passive.mobile.law.6.1') ? '85%' : '75%';
      effects.push(`按各自物理基准的 100%／75%／50% 结算。若首击击倒原选主目标，两个副目标均按 ${breakthrough} 结算。每个目标的心法附伤 +${level}。`);
      break;
    }
    case JIUJIE_SKILL_ID.Thunderstorm:
      effects.push(`锁定 1／2／3 名目标时，法攻差和心法附伤按 90%／80%／70% 结算，之后额外加 ${level * 4 / 10} 点。命中存活目标附电芒。`);
      break;
    case JIUJIE_SKILL_ID.Absorb: {
      const increase = actor.passives.includes('jiujie.passive.mobile.thunder.5.2') ? '18%' : '12%';
      effects.push(`心法附伤 +${level * 18 / 10}。收印先驱散一项普通增益，本击伤害提高 ${increase}。`);
      break;
    }
    case JIUJIE_SKILL_ID.DivineGuardian:
      effects.push(`获得持续 3 回合的 ${jiujieWardAmount(actor, level)} 点法术护盾。`);
      break;
    case JIUJIE_SKILL_ID.Calm:
      effects.push('解除目标的一项可解除的常规封印。施法者须能正常使用神通。');
      break;
    case JIUJIE_SKILL_ID.Suppress:
      effects.push('基础封印参数 45，实际命中率由双方封印属性及修为决定。命中后封印器诀 2 回合，施放回合计入。');
      break;
    case JIUJIE_SKILL_ID.FiveThunder:
      effects.push(`固定伤害取目标当前气血的 10%，最多 ${15 * level}，最低留 1 点气血。`);
      break;
    case JIUJIE_SKILL_ID.Tribulation:
      effects.push(option.costs.barrier
        ? '施放时消耗整层天罡护体。若下令时锁定的护盾失效，渡劫取消。'
        : `本次施放需支付 ${option.costs.hp} 点气血。后获得的护盾照常保留。`);
      effects.push(actor.tags.includes('sect.jiujie.thunder')
        ? '以三目标万钧雷狱为基准，依序造成 160%／120%／100% 法术伤害。'
        : '以飞霆的单人基准，依序造成 150%／90%／60% 物理伤害。');
      break;
  }
  return { effects };
}

const percent = (ratio: number) => Math.round(ratio * 1000) / 10;

function statusDescription(status: StatusDef, env: ExprEnv): string {
  const changes = [];
  if (status.sealScope) changes.push(describeSeal(status.sealScope));
  for (const [label, physical, spell] of [
    [
      status.consumeAfterDamagingAction ? '下一次造成的' : '造成的',
      status.damageDealtPhysical ?? 1,
      status.damageDealtSpell ?? 1,
    ],
    ['受到的', status.damageTakenPhysical ?? 1, status.damageTakenSpell ?? 1],
  ] as const) {
    const describe = (kind: string, factor: number) =>
      `${label}${kind}伤害${factor < 1 ? '降低' : '提高'} ${percent(Math.abs(factor - 1))}%`;
    if (physical === spell && physical !== 1)
      changes.push(describe('物理和法术', physical));
    else {
      if (physical !== 1) changes.push(describe('物理', physical));
      if (spell !== 1) changes.push(describe('法术', spell));
    }
  }
  // These effects scale an attribute by a ratio. Read the coefficient without
  // reading the chosen enemy's actual panel.
  for (const [attr, label, expression] of [
    ['speed', '速度', status.speedMod],
    ['magicDef', '法术防御', status.attrMods?.magicDef],
    ['physicalAtk', '物理攻击', status.attrMods?.physicalAtk],
    ['magicAtk', '法术攻击', status.attrMods?.magicAtk],
  ] as const) {
    if (typeof expression !== 'string') continue;
    const factor = new RegExp(`^(-?)target\\.${attr}\\*(.+)$`).exec(expression);
    if (!factor) continue;
    const ratio = evalExpr(factor[2], env) * (factor[1] ? -1 : 1);
    if (ratio)
      changes.push(
        `${label}${ratio < 0 ? '降低' : '提高'} ${percent(Math.abs(ratio))}%`,
      );
  }
  return changes.join('、') || status.description?.replace(/。$/, '') || '';
}

function targetLabel(effect: SkillEffect, count: number) {
  if (effect.targeting?.side === 'self' || (effect.type === 'applyStatus' && effect.self))
    return '自身';
  if (effect.when?.targetSlot === 'primary') return '主目标';
  return count > 1 ? '每个目标' : '目标';
}

function describeStatus(
  status: StatusDef,
  effect: Extract<SkillEffect, { type: 'applyStatus' }>,
  duration: number,
  count: number,
  env: ExprEnv,
) {
  if (status.healingPerRound !== undefined)
    return `为至多 ${count} 名最低血线友方施加${status.name}，每回合末基础恢复 ${Math.floor(evalExpr(status.healingPerRound, env))} 点气血，共 ${duration} 次。`;
  if (status.onTick?.ratioOfMaxHp !== undefined) {
    const cap =
      status.onTick.hpCap === undefined
        ? ''
        : `，单次基础上限 ${Math.floor(evalExpr(status.onTick.hpCap, env))} 点`;
    return `对至多 ${count} 名副目标附加${status.name}，每回合末损失 ${percent(status.onTick.ratioOfMaxHp)}% 最大气血${cap}，共 ${duration} 次。`;
  }
  const description = statusDescription(status, env);
  const application = effect.hit === 'seal' ? '尝试施加' : '施加';
  return `对${targetLabel(effect, count)}${application}${status.name}，持续 ${duration} 回合。${description ? `${description}。` : ''}`;
}

function previewWuxiang(actor: Unit, skill: SkillDef, option: CombatV6SkillCommandOption): CombatV6SkillPreview {
  const still = actor.resources.find(resource => resource.id === WUXIANG_RESOURCE_ID.Still)?.current ?? 0;
  const fierce = actor.resources.find(resource => resource.id === WUXIANG_RESOURCE_ID.Fierce)?.current ?? 0;
  const open = actor.statuses.some(active => active.kind === 'wuxiang.open_vessel');
  const effects: string[] = [];
  switch (skill.id) {
    case WUXIANG_SKILL_ID.Pierce:
    case WUXIANG_SKILL_ID.Strike: {
      const fierceCast = skill.id === WUXIANG_SKILL_ID.Strike;
      const extra = still + fierce + 1 < (open ? 3 : 2) ? wuxiangExtraThoughtChance(actor, skill.id) : 0;
      effects.push(fierceCast ? '对首目标造成 2 段法术伤害。' : `法术攻击至多 ${option.targetCount} 名敌人。`);
      effects.push(`蓄 1 枚${fierceCast ? '烈念' : '寂念'}。${extra ? `还有空位时，额外蓄念概率 ${percent(extra)}%。` : ''}`);
      if (fierceCast) effects.push(`两段均有效时，冰封基础概率 ${wuxiangIceBasePercent(actor, 2)}%。`);
      break;
    }
    case WUXIANG_SKILL_ID.Stars:
      effects.push(`消耗 ${still} 枚寂念，法术攻击至多 ${option.targetCount} 名敌人。`);
      if (actor.passives.includes('wuxiang.passive.compassion.terminal')) effects.push('首目标受到有效伤害且存活时，有 50% 概率留下火纹。');
      break;
    case WUXIANG_SKILL_ID.Burn:
      effects.push(`消耗 ${fierce} 枚烈念，对首目标造成至多 ${3 + fierce} 段法术伤害。`);
      effects.push(`全部命中有效时，冰封基础概率 ${wuxiangIceBasePercent(actor, 3 + fierce)}%。`);
      break;
    case WUXIANG_SKILL_ID.Ward: {
      const ward = wuxiangWardValues(actor);
      effects.push(`基础护盾 ${ward.amount} 点，持续 3 回合。物伤减免 ${percent(ward.physical)}%，法伤减免 ${percent(ward.spell)}%。`);
      if (actor.passives.includes('wuxiang.passive.compassion.rescue')) effects.push('用于气血低于 40% 的其他人物时，盾量提高 10%。');
      break;
    }
    case WUXIANG_SKILL_ID.Open:
      effects.push('未来 7 回合心念上限为 3，主动法术额外忽视 12% 法防。');
      break;
    case WUXIANG_SKILL_ID.Overload: {
      const { total, ratio } = wuxiangUltimateAllocation(actor);
      effects.push(`随机结成 ${total} 枚临时心念，每枚有 ${percent(ratio)}% 概率为寂念。烈念集中攻击首目标。`);
      break;
    }
  }
  return { effects };
}

function previewBailu(actor: Unit, skill: SkillDef, option: CombatV6SkillCommandOption): CombatV6SkillPreview | undefined {
  const level = skillLevelOf(actor, skill.id);
  switch (skill.id) {
    case BAILU_SKILL_ID.Zhuxie: {
      const base = bailuGroupSealChance(actor, false);
      const low = bailuGroupSealChance(actor, true);
      const effects = [`法术攻击至多 ${option.targetCount} 名敌人。首目标附加失魂的基础概率为 ${percent(base)}%。`];
      if (low > base) effects.push(`首目标伤前高于半血时伤害结果提高 30%，低于半血时触发率乘 1.3，失魂概率为 ${percent(low)}%。`);
      if (actor.passives.includes('bailu.passive.song.shock')) {
        effects.push(low > base
          ? `首目标实际扣血超过气血上限的 20% 时，失魂概率为 ${percent(bailuGroupSealChance(actor, false, true))}%，伤前低于半血时为 ${percent(bailuGroupSealChance(actor, true, true))}%。`
          : '首目标实际扣血超过气血上限的 20% 时，失魂概率额外提高 10 个百分点。');
      }
      return { effects };
    }
    case BAILU_SKILL_ID.Shihun:
      return { effects: [`物理防御降低当前有效物防的 25% 加 ${level} 点，最多降至 0。`] };
    case BAILU_SKILL_ID.Dingshen:
      return { effects: [`下回合封印命中降低 ${actor.passives.includes('bailu.passive.edict.steady') ? 15 : 20} 个百分点。`] };
    case BAILU_SKILL_ID.Jinsheng:
      return { effects: [`首目标必中，副目标按对应封印命中率的 ${percent(bailuBellSealFactor(level))}% 判定。施放后休息一回合。`] };
    case BAILU_SKILL_ID.Qingxin:
      return { effects: [`清除自身可解除异常，被封概率降低 35 个百分点并持续 4 回合。基础护盾 ${15 * actor.level} 点，持续 5 回合。`] };
    default:
      return;
  }
}

function previewWanqiao(actor: Unit, skill: SkillDef, option: CombatV6SkillCommandOption, units: readonly Unit[]): CombatV6SkillPreview | undefined {
  const q = actor.resources.find(resource => resource.id === WANQIAO_RESOURCE_ID.Chime)?.current ?? 0;
  switch (skill.id) {
    case WANQIAO_SKILL_ID.Flow:
    case WANQIAO_SKILL_ID.Wind: {
      const attr = skill.id === WANQIAO_SKILL_ID.Flow ? '速度' : '物攻';
      return { effects: units.filter(unit => unit.side === actor.side && option.selectableTargetIds.includes(unit.id)).map(ally => {
        const values = wanqiaoSupportValues(actor, skill.id, ally);
        return `${ally.name}${attr} +${values.ally}，自身法攻 +${values.self}，持续 5 回合。`;
      }) };
    }
    case WANQIAO_SKILL_ID.Refill:
      return option.costs.hp < actor.attrs.hp
        ? { effects: [`当前报价下施放后剩余 ${actor.attrs.hp - option.costs.hp} 点气血。`] }
        : { effects: ['支付后须至少剩余 1 点气血。'] };
    case WANQIAO_SKILL_ID.Chorus:
      return option.costs.mpRange && q < 7 ? { effects: [
        `清音远度有 ${q > 3 ? 75 : 50}% 概率多打一名敌人。法力达到 ${option.costs.mpRange[1]} 才判定额外目标。`,
      ] } : undefined;
    case WANQIAO_SKILL_ID.Resonate:
    case WANQIAO_SKILL_ID.Ultimate:
      return actor.passives.includes('wanqiao.passive.subtlety.cloud_break')
        ? { effects: ['一啸穿云使溢伤提高 20%，施放后有 20% 概率免于调息。'] }
        : undefined;
    default:
      return;
  }
}

function previewSkill(
  actor: Unit,
  skill: SkillDef,
  option: CombatV6SkillCommandOption,
  state: BattleState,
  skills: Map<string, SkillDef>,
  statusDefs: Map<string, StatusDef>,
): CombatV6SkillPreview {
  const source = { ...actor, combatFacts: { ...actor.combatFacts } };
  const currentMark = source.statuses
    .map((status) => statusDefs.get(status.id))
    .find((status) => status?.kind === TIANYAN_MARK_KIND)?.name;
  const targets = option.selectableTargetIds
    .flatMap((id) => {
      const unit = state.units.find((entry) => entry.id === id);
      return unit && isStanding(unit) ? [unit] : [];
    })
    .slice(0, option.targetCount);
  const actionTargetIds = targets.map((target) => target.id);
  const action = {
    sourceId: source.id,
    skillId: skill.id,
    primaryTargetId: actionTargetIds[0],
    targetIds: actionTargetIds,
    initialSourceStatusIds: source.statuses.map((status) => status.id),
    initialStatusIdsByTarget: {},
    initialStatusKindsByTarget: {},
    resourceGains: {},
    hpRestoreGains: {},
    impactDamageByTarget: {},
    failed: false,
  };
  const context = { state, currentAction: action, skills, statusDefs };
  const env = {
    state,
    source,
    skillLevel: skillLevelOf(source, skill.id),
    targets: targets.length,
    actionTargetIds,
    skills,
    statusDefs,
  };
  const value = (expr: Expr | undefined) => evalExpr(expr, env);
  const matches = (when?: EffectWhen, target?: Unit) =>
    matchesWhen(context, when, {
      source,
      target,
      skill,
      skillId: skill.id,
      kind: 'spell',
      origin: 'action-direct',
    });
  const preview: CombatV6SkillPreview = { currentMark, effects: [] };
  if (skill.requirement !== undefined && !value(skill.requirement))
    return preview;

  const changesMark = (effect: SkillEffect) =>
    effect.type === 'applyStatus' &&
    statusDefs.get(effect.statusId)?.kind === TIANYAN_MARK_KIND;
  const nextMark = (skill.successEffects ?? []).flatMap((effect) => {
    if (effect.type !== 'applyStatus' || !matches(effect.when, source))
      return [];
    const status = statusDefs.get(effect.statusId);
    return status?.kind === TIANYAN_MARK_KIND ? [status.name] : [];
  })[0];
  if (nextMark && nextMark !== currentMark) preview.nextMark = nextMark;
  if (!targets.length) return preview;

  const effects = preview.effects;
  const modifiers = [
    ...(skill.modifiers ?? []),
    ...source.passives.flatMap((id) => {
      const passive = skillOf(skills, source, id);
      return id.startsWith('tianyan.passive.')
        ? (passive?.modifiers ?? [])
        : [];
    }),
  ];
  const sum = (
    key:
      | 'damageBonus'
      | 'defenseIgnoreAdd'
      | 'barrierDamageBonus'
      | 'sealChanceAdd',
    primaryOnly = false,
  ) =>
    modifiers.reduce((total, modifier) => {
      if ((modifier.when?.targetSlot === 'primary') !== primaryOnly) return total;
      const expr = modifier[key];
      // A chosen target can add further modifiers. Do not report a guessed
      // target-dependent value as a guaranteed result before target selection.
      if (typeof expr === 'string' && /\btarget(?:\.|[A-Z])/.test(expr))
        return total;
      return total + (matches(modifier.when, primaryOnly ? targets[0] : undefined) ? value(expr) : 0);
    }, 0);
  const bonus = sum('damageBonus');
  const ignore = sum('defenseIgnoreAdd');
  const barrier = sum('barrierDamageBonus');
  const seal = sum('sealChanceAdd') + sum('sealChanceAdd', true);
  const primaryBonus = sum('damageBonus', true);
  for (const effect of [
    ...skill.effects,
    ...(skill.successEffects ?? []).filter((effect) => !changesMark(effect)),
  ]) {
    let recipients = targets;
    if (
      effect.targeting?.side === 'self' ||
      (effect.type === 'applyStatus' && effect.self)
    )
      recipients = [source];
    if (
      effect.targeting?.side === 'ally' &&
      effect.targeting.mode === 'lowestHp'
    ) {
      const allies = selectableAllyTargets(
        source,
        state.units,
        skills,
        statusDefs,
      );
      const injured = effect.targeting.preferInjured
        ? injuredAllyTargets(source, allies, skills, statusDefs)
        : [];
      recipients = (injured.length ? injured : allies)
        .sort(
          (a, b) =>
            a.attrs.hp / a.attrs.maxHp - b.attrs.hp / b.attrs.maxHp ||
            a.slot - b.slot,
        )
        .slice(0, Math.max(1, Math.floor(value(effect.targeting.count ?? 1))));
    }
    const matched = recipients.filter((target) => matches(effect.when, target));
    if (!matched.length) continue;
    switch (effect.type) {
      case 'emitMechanic':
        preview.reactionName = [preview.reactionName, effect.name].filter(Boolean).join('＋');
        break;
      case 'modifyFact':
        source.combatFacts[effect.key] = value(effect.value);
        break;
      case 'spellHit':
        effects.push(
          `对${matched.length > 1 ? `至多 ${matched.length} 名` : '一名'}敌人造成法术伤害。`,
        );
        break;
      case 'applyStatus': {
        const status = statusDefs.get(effect.statusId);
        if (status)
          effects.push(
            describeStatus(
              status,
              effect,
              Math.max(1, Math.floor(value(effect.duration))),
              matched.length,
              env,
            ),
          );
        break;
      }
      case 'applyBarrier':
        effects.push(
          `获得或刷新${effect.name}护盾，基础值 ${Math.floor(value(effect.power))} 点，持续 ${Math.floor(value(effect.duration))} 回合。`,
        );
        break;
      case 'heal': {
        const amount = Math.floor(
          value(effect.power) +
            (effect.includeHealPower === false
              ? 0
              : effectiveAttrs(source).healPower),
        );
        const scope =
          effect.targeting?.mode === 'lowestHp'
            ? `至多 ${matched.length} 名最低血线友方`
            : skill.targeting.side === 'self'
              ? '自身'
              : '选定友方';
        const full =
          effect.targeting?.mode === 'lowestHp' &&
          injuredAllyTargets(source, matched, skills, statusDefs).length === 0;
        effects.push(
          `治疗${scope}，基础 ${amount} 点气血${full ? '，当前没有可恢复气血' : ''}。`,
        );
        break;
      }
      case 'restoreMp':
        effects.push(
          `自身最多恢复 ${Math.floor(value(effect.power))} 点法力。`,
        );
        break;
      case 'dispel': {
        const scope = targetLabel(effect, matched.length);
        const categories = effect.categories?.includes('buff')
          ? '可驱散增益'
          : '可驱散的持续伤害或普通减益';
        effects.push(
          `尝试驱散${scope}至多 ${Math.floor(value(effect.maxCount ?? 1))} 个${categories}。`,
        );
        break;
      }
    }
  }

  if (bonus)
    effects.push(
      `按当前状态，本次法术直接伤害修正 ${bonus > 0 ? '+' : '−'}${percent(Math.abs(bonus))}%。`,
    );
  if (primaryBonus)
    effects.push(`对主目标的本次法术直接伤害加成额外提高 ${percent(primaryBonus)} 个百分点。`);
  if (actor.passives.includes(TIANYAN_HARMONY) &&
      skill.successEffects?.some(e => e.type === 'modifyFact' && e.key === TIANYAN_CHAOS_READY)) {
    const lights = tianyanLitMarkIds(actor.combatFacts)
      .map(id => statusDefs.get(id)?.name.replace('行法印', '')).join('、');
    const next = tianyanLitMarkIds(source.combatFacts).length;
    if (actor.combatFacts?.[TIANYAN_CHAOS_READY])
      effects.push('本次消耗余下的混沌，随后从本次法术的一行重新积累。');
    else if (source.combatFacts[TIANYAN_CHAOS_READY])
      effects.push('本次集齐五行，下一道五行法术也获得混沌。');
    else
      effects.push(`天人已点亮 ${lights || '无'}，本次施放后为 ${next}/5 行。`);
  }
  const nextDoubleRound = actor.combatFacts?.[TIANYAN_DOUBLE_READY_ROUND];
  if (nextDoubleRound && nextDoubleRound > state.round)
    effects.push(`镇世双克冷却中，第 ${nextDoubleRound} 回合可再次触发。`);
  if (ignore) effects.push(`本次额外忽视 ${percent(ignore)}% 法术防御。`);
  if (barrier) effects.push(`对护盾额外造成 ${percent(barrier)}% 伤害。`);
  if (seal)
    effects.push(`本次封印命中率 ${seal > 0 ? '+' : ''}${formatRatioPercent(seal, 1)}。`);
  const recovery = pvpRecoveryMultiplier(state);
  if (recovery < 1) effects.push(`久战衰减：上述基础气血恢复结算时仅保留${percent(recovery)}%。`);
  return preview;
}

/** Used only for command options already authorized for the requesting actor. */
export function withCombatV6SkillPreviews(
  state: BattleState,
  skillDefs: readonly SkillDef[],
  statuses: readonly StatusDef[],
  options: CombatV6CommandOptions,
): CombatV6CommandOptionsView {
  const actor = state.units.find((unit) => unit.id === options.unitId);
  if (
    !actor ||
    !options.skills.some((option) =>
      option.skillId.startsWith('tianyan.skill.') || option.skillId.startsWith('wuxiang.skill.') ||
      option.skillId.startsWith('bailu.skill.') || option.skillId.startsWith('wanqiao.skill.') || option.skillId.startsWith('jiujie.skill.'),
    )
  )
    return options;
  const skills = new Map(skillDefs.map((skill) => [skill.id, skill]));
  const statusDefs = new Map(statuses.map((status) => [status.id, status]));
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
    options.skills.flatMap((option): [string, CombatV6SkillPreview][] => {
      const skill = skillOf(skills, actor, option.skillId);
      if (skill?.school === JIUJIE_V6_ID) return [[skill.id, previewJiujie(actor, skill, option)]];
      if (skill?.school === 'wuxiang') return [[skill.id, previewWuxiang(actor, skill, option)]];
      if (skill?.school === BAILU_V6_ID) {
        const preview = previewBailu(actor, skill, option);
        return preview ? [[skill.id, preview]] : [];
      }
      if (skill?.school === WANQIAO_V6_ID) {
        const preview = previewWanqiao(actor, skill, option, previewState.units);
        return preview ? [[skill.id, preview]] : [];
      }
      if (skill?.school !== TIANYAN_V6_ID) return [];
      return [
        [
          skill.id,
          previewSkill(actor, skill, option, previewState, skills, statusDefs),
        ],
      ];
    }),
  );
  return { ...options, skillPreviews };
}
