import {
  effectiveAttrs,
  skillOf,
} from '@daoyou/combat-core';
import { skillLevelOf } from '@daoyou/combat-core/expr';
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
  tianyanElementOf, tianyanMarkId, tianyanMarkOf, tianyanReactionOf, tianyanUltimateForm,
} from '@daoyou/game-content/sects/tianyan';
import type {
  CombatV6CommandOptionsView,
  CombatV6SkillPreview,
} from '@daoyou/game-domain/combat';
import { tianyanUltimateHeal } from './daoyou/tianyan.js';
import { observeAutoBattle } from './auto-observation.js';
import { WUXIANG_RESOURCE_ID, WUXIANG_SKILL_ID } from '@daoyou/game-content/sects/wuxiang';
import { wuxiangExtraThoughtChance, wuxiangIceBasePercent, wuxiangUltimateAllocation, wuxiangWardValues } from './daoyou/wuxiang.js';
import { BAILU_SKILL_ID, BAILU_V6_ID } from '@daoyou/game-content/sects/bailu';
import { bailuBellSealFactor, bailuGroupSealChance } from './daoyou/bailu.js';
import { WANQIAO_RESOURCE_ID, WANQIAO_SKILL_ID, WANQIAO_V6_ID } from '@daoyou/game-content/sects/wanqiao';
import { wanqiaoSupportValues } from './daoyou/wanqiao.js';

import { JIUJIE_SKILL_ID, JIUJIE_V6_ID } from '@daoyou/game-content/sects/jiujie';
import { jiujieSlashIgnorePercent, jiujieWardAmount } from './daoyou/jiujie.js';

function previewJiujie(actor: Unit, skill: SkillDef, option: CombatV6SkillCommandOption): CombatV6SkillPreview {
  const level = skillLevelOf(actor, skill.id);
  const effects: string[] = [];
  switch (skill.id) {
    case JIUJIE_SKILL_ID.ThunderSlash:
      effects.push(`忽视 ${jiujieSlashIgnorePercent(actor)}% 物防，心法附伤 +${level}。`);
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

const tianyanReactionDetails: Record<string, string> = {
  燎原: '增加攻击席位，补不到额外目标时提高首目标伤害。',
  烬垒: '有效命中后，给自身和气血比例最低的一名其他友方施加物法护盾。',
  淬锋: '本次天锋忽视目标 12% 法防。',
  凝露: '有效命中后，立即为气血比例最低的伤员回血。',
  滋荣: '有效命中后，为气血比例最低的可治疗友方附上两次回血。',
  断枝: '首目标命中后，先驱散其一项普通增益。器诀增益保留，护盾按本击正常结算。',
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
    const form = tianyanUltimateForm(actor, round);
    if (form === 'generate') {
      const base = tianyanUltimateHeal(skillLevelOf(actor, skill.id), effectiveAttrs(actor).magicAtk);
      effects.push(`生式：最多 ${option.targetCount} 名敌人，命中后立即治疗至多两名伤员，每人基础恢复 ${base} 点气血。`);
    } else if (form === 'overcome') effects.push('克式：只攻击首目标，忽视40%法防并额外损毁护盾。');
    else effects.push('上回合须以普通五行神通成功相生或相克。');
    if (form) effects.push('施放后休息一回合。');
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
          previewTianyan(actor, skill, option, state.round, statusDefs),
        ],
      ];
    }),
  );
  return { ...options, skillPreviews };
}
