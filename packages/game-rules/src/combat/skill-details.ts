import { skillDomain } from '@daoyou/combat-core/seal';
import { describeSeal } from './seal-description.js';
import { EffectType, HookName } from '@daoyou/combat-core/enums';
import type {
  SkillDef,
  SkillEffect,
  StatusDef,
} from '@daoyou/combat-core/types';
import {
  BEAST_COMBO_SKILL_IDS,
  BEAST_SKILL_CONTENT,
} from '@daoyou/game-content/beasts';
import { DAO_EQUIPMENT_ARTS_V1 } from '@daoyou/game-content/equipment/special';
import { formatRatioPercent } from '../presentation/numbers.js';

const arts = new Map(DAO_EQUIPMENT_ARTS_V1.map((art) => [art.skill.id, art]));
const beastPhysicalPenaltyRule = '多项灵兽技能的自身物伤代价同时生效时，只取最大降幅。';

function beastPassiveDescription(skill: SkillDef): string | undefined {
  const effect = BEAST_SKILL_CONTENT.find(
    (entry) => entry.id === skill.id,
  )?.effect;
  if (!effect) return;
  switch (effect.type) {
    case 'flight':
      return `命中提高 ${formatRatioPercent(effect.hitFactor - 1)}，躲避提高 ${formatRatioPercent(effect.dodgeFactor - 1)}。对手判定物理攻击命中时，最终命中率按原值的 ${formatRatioPercent(1 - effect.evasionChance)} 计算。`;
    case 'fortune':
      return `受到物理或法术暴击时，暴击的额外伤害降低 ${formatRatioPercent(1 - effect.criticalExtraFactor)}。`;
    case 'coordination':
      return `己方每多一种在场、存活且与自身不同种的灵兽，物理伤害增加自身等级除以 ${effect.levelDivisor} 的数值，合计后向下取整。自身被封概率按原值的 ${formatRatioPercent(effect.sealTakenFactor)} 计算。`;
    case 'sweepingStrike':
      return `消耗当前气血的 ${formatRatioPercent(effect.hpRatio)}，至少保留 1 点。必中所选目标及另外两名随机敌人，主目标受到普通物理伤害的 ${formatRatioPercent(effect.primaryFactor)}，副目标各受到 ${formatRatioPercent(effect.secondaryFactor)}。`;
    case 'spiritSurge':
      return `提升法攻，数值为完整魔力属性除以 ${effect.magicDivisor}，向下取整，持续 ${effect.duration} 回合。重施刷新持续时间。法力消耗为自身等级除以 ${effect.costMpLevelDivisor} 后向下取整，再加 ${effect.costMpBase} 点。`;
    case 'spiritConversion':
      return `魔力的基础法攻加成转为法防。每点魔力增加的法防为成长减 ${effect.growthSubtract}，最低为 0。魔力提供原法力上限加成的 ${formatRatioPercent(effect.manaContributionFactor)}。`;
    case 'windPursuit':
      return `攻击速度低于自身的目标时，物理、法术和主动固定伤害提高 ${formatRatioPercent(effect.factor - 1)}。群攻按每个目标的速度判断。`;
    case 'goldenStrike':
      return `普通攻击、连击追加攻击或直接主动物理攻击命中时，有 ${formatRatioPercent(effect.chance)} 概率打出普通非暴击伤害的 ${formatRatioPercent(effect.factor)}。`;
    case 'eightfoldFlame':
      return `消耗 ${effect.costMp} 点法力，法术攻击至多 ${effect.maxTargets} 名敌人。法术伤害系数为 ${formatRatioPercent(effect.coefficient)}，附伤为 ${effect.powerBase} 点加技能等级的 ${formatRatioPercent(effect.powerPerLevel)}。直接命中存活目标时，有 ${formatRatioPercent(effect.weakenChance)} 概率随机降低其物攻、物防、速度或法攻与法防中的一组 ${formatRatioPercent(effect.weakenRatio)}，持续 ${effect.duration} 回合。再次削弱时替换并刷新。`;
    case 'allSeeing':
      return `以随机顺序施展自身已学的攻击技能，逐招选靶并结算原费用。法力不足时结束连招。冷却 ${effect.cooldownRounds} 回合。`;
    case 'mountainBreaker':
      return `消耗自身等级 + ${effect.costMpBase} 法力，攻击 1 个目标。伤害按双方物理攻击之差计算，正差增益上限为自身等级 × 8。`;
    case 'karmicRetribution':
      return `消耗自身等级 + ${effect.costMpBase} 法力，攻击 1 个目标。${formatRatioPercent(effect.evilChance)} 概率触发恶报，造成普通物理伤害的 ${formatRatioPercent(effect.evilFactor)}；恶报暴击为普通物理伤害的 ${formatRatioPercent(effect.evilFactor * 1.5)}。其余概率触发善报，为目标恢复普通物理伤害的 ${formatRatioPercent(effect.goodFactor)}；善报暴击恢复 ${formatRatioPercent(effect.goodFactor * 2)}。`;
    case 'radiantBarrier':
      return `受到伤害并损失气血时，有 ${formatRatioPercent(effect.chance)} 概率获得本次气血损失 ${formatRatioPercent(effect.ratio)} 的护盾。护盾可叠加至最大气血的 ${formatRatioPercent(effect.maxHpRatio)}，每回合末衰减 ${formatRatioPercent(effect.decayRatio)}。`;
    case 'constitutionGrowthHp':
      return `气血上限额外增加「体质 × 成长」的 ${formatRatioPercent(effect.multiplier)}，向下取整。`;
    case 'bloodthirstyPursuit':
      return `普攻或连击使目标气血降至 0 时，追击另一名存活敌人。追击造成普通物理伤害的 ${formatRatioPercent(effect.factor)}，可暴击，每回合最多一次。`;
    case 'surpriseSpell':
      return `第 2 回合或以后入场时，入场后首次主动法术伤害提高 ${formatRatioPercent(effect.factor - 1)}，覆盖整次群攻及其法术连击。`;
    case 'magicAttributeBoost':
      return `法术攻击增加完整魔力属性的 ${formatRatioPercent(effect.multiplier)}，向下取整。`;
    case 'strengthGrowthTradeoff':
      return `物理攻击增加「完整力量 × 成长」的 ${formatRatioPercent(effect.attackMultiplier)}，物理防御降低完整力量的 ${formatRatioPercent(effect.defenseMultiplier)}，分别向下取整。`;
    case 'spellDefense':
      return `为自身施加护体灵罡，所受法术伤害降低 ${formatRatioPercent(1 - effect.takenFactor)}，持续 ${effect.duration} 回合。法力消耗为自身等级除以 ${effect.costMpLevelDivisor} 后向下取整，再加 ${effect.costMpBase} 点。`;
    case 'swiftStrike':
      return `必中一名敌人，固定伤害为完整力量的 ${formatRatioPercent(effect.strengthMultiplier)} 加当前速度除以 ${effect.speedDivisor}。对人物造成 ${formatRatioPercent(effect.playerFactor)} 的伤害。法力消耗为自身等级除以 ${effect.costMpLevelDivisor} 后向下取整，再加 ${effect.costMpBase} 点。`;
    case 'barrierBreaker':
      return `消耗自身等级加 ${effect.costMpBase} 点法力，必中一名敌人。忽视铁骨或高级铁骨提供的物防。攻击执行防御指令的目标时，基础物理伤害提高至 ${formatRatioPercent(effect.defendFactor)}，再附加自身等级的 ${formatRatioPercent(effect.powerPerLevel)} 作为威力。`;
    case 'mindShatter':
      return `必中一名敌人，造成普通物理伤害的 ${formatRatioPercent(effect.physicalFactor)}，同时削减目标法力。即时削减量取「本次气血损失 ÷ ${effect.mpDamageDivisor} + 自身等级 ÷ ${effect.mpLevelDivisor}」的 ${formatRatioPercent(effect.mpDamageFactor)}。下回合再削减「完整力量 ÷ ${effect.periodicStrengthDivisor} + ${effect.periodicBase}」点法力。两次削减均向下取整，后续削减保留较高值。法力消耗为自身等级除以 ${effect.costMpLevelDivisor} 后向下取整，再加 ${effect.costMpBase} 点。`;
    case 'unanticipated':
      return `使用本回合己方灵兽尚未施展过的技能时，伤害提高 ${formatRatioPercent(effect.factor - 1)}，覆盖本次群攻及其法术连击。`;
    case 'ghost':
      return `死亡后第 ${effect.delay} 个回合开始复活，气血恢复至可恢复上限。无法接受普通气血恢复，免疫控制、减益和持续伤害；涅槃重生失效。被镇魂击杀后无法复活，等待期间不计存活。`;
    case 'exorcism':
      return `对灵魂体目标的物理和法术伤害提高 ${formatRatioPercent(effect.factor - 1)}，击杀后阻止其本次复活。`;
    case 'denial':
      return `免疫控制、减益和持续伤害，无法获得增益；灵魂体、涅槃重生、定神（均含高级版）及解厄、高级避厄失效。受到灵魂体造成的物理与法术伤害增加 ${formatRatioPercent(effect.ghostDamageFactor - 1)}。${effect.spellFactor < 1 ? `所受法术伤害降低 ${formatRatioPercent(1 - effect.spellFactor)}。` : ''}`;
    case 'poison':
      return `普通攻击使目标实际损失气血且目标仍存活时，有 ${formatRatioPercent(effect.chance)} 概率使其中毒 ${effect.duration} 回合；中毒期间每回合损失其最大气血的 ${formatRatioPercent(effect.hpRatio)} 和最大法力的 ${formatRatioPercent(effect.mpRatio)}。${effect.immune ? '自身免疫此毒。' : ''}`;
    case 'miracle':
      return `${effect.immune ? '免疫' : '回合末解除'}可驱散的控制、减益和持续伤害状态。`;
    case 'concentration':
      return `免疫可驱散的控制状态，自身造成的物理伤害降低 ${formatRatioPercent(1 - effect.physicalFactor)}。${effect.dodgeBonus ? `躲避增加 ${effect.dodgeBonus} 点。` : ''}${beastPhysicalPenaltyRule}`;
    case 'eternity':
      return `获得可延长的增益时，持续时间增加 ${formatRatioPercent(effect.factor - 1)}，向下取整，最多额外 ${effect.maxExtra} 回合。`;
    case 'stealth':
      return `每场首次出战时隐身 ${effect.minDuration}～${effect.maxDuration} 回合（含入场回合），使没有灵觉或看破效果的敌人无法攻击自身。期间不能施法，自身造成的物理伤害降低 ${formatRatioPercent(1 - effect.physicalFactor)}。${beastPhysicalPenaltyRule}`;
    case 'perception':
      return `能看破隐身，攻击隐身目标。${effect.dodgeBonus ? `躲避增加 ${effect.dodgeBonus} 点。` : ''}`;
    case 'spellRepeat':
      return `施放直接造成伤害的法术后，有 ${formatRatioPercent(effect.chance)} 概率对原目标免费追加一次。追加伤害为正常值的 ${formatRatioPercent(effect.factor)}。`;
    case 'spellFluctuation':
      return `法术伤害在正常值的 ${formatRatioPercent(effect.min)}～${formatRatioPercent(effect.max)} 之间波动。${effect.suppressReflection ? '免于触发目标的灵法反震。' : ''}`;
    case 'groupSpell':
      return `消耗 ${effect.costMp} 点法力，初始攻击 1 名敌人。每满 ${effect.levelsPerTarget} 级增加 1 名目标，最多 ${effect.maxTargets} 名。法术伤害系数为 ${formatRatioPercent(effect.coefficient)}，附伤为 ${effect.powerBase} 点加${effect.powerPerLevel === 1 ? '自身等级' : `自身等级的 ${formatRatioPercent(effect.powerPerLevel)}`}。`;
    case 'spellHit':
      return `消耗 ${effect.costMp} 点法力，攻击 1 名敌人。法术伤害系数为 ${formatRatioPercent(effect.coefficient)}，附伤为 ${effect.powerBase} 点加${effect.powerPerLevel === 1 ? '自身等级' : `自身等级的 ${formatRatioPercent(effect.powerPerLevel)}`}。`;
    case 'parry':
      return `每回合首次被可招架的物理攻击命中时，伤害降低 ${formatRatioPercent(1 - effect.factor)}。`;
    case 'defenseTraining':
      return `物理防御增加自身等级的 ${formatRatioPercent(effect.perLevel)}，向下取整。自身法术伤害降低 ${formatRatioPercent(1 - effect.spellFactor)}。`;
    case 'strengthTraining':
      return `物理攻击增加自身等级的 ${formatRatioPercent(effect.perLevel)}，向下取整。攻击时无视招架，攻击拥有铁骨或高级铁骨的目标时物理伤害降低 ${formatRatioPercent(1 - effect.versusDefenseFactor)}。`;
    case 'wisdom':
      return `法术技能的法力消耗降低 ${formatRatioPercent(1 - effect.factor)}，与其他减耗相乘后向下取整。`;
    case 'sneakAttack':
      return `物理伤害提高 ${formatRatioPercent(effect.factor - 1)}，物理攻击不触发目标的反击与反震。`;
    case 'spellResistance':
      return `受到的法术伤害降低 ${formatRatioPercent(1 - effect.takenFactor)}，自身造成的物理伤害降低 ${formatRatioPercent(1 - effect.physicalFactor)}。`;
    case 'lifesteal':
      return `直接物理攻击使目标损失气血时，自身回复该次气血损失的 ${formatRatioPercent(effect.ratio)}，向下取整，最多回复至可恢复气血上限。`;
    case 'reflection':
      return `受到直接${effect.kind === 'physical' ? '物理' : '法术'}攻击并损失气血时，有 ${formatRatioPercent(effect.chance)} 概率对攻击者造成固定伤害，数值为该次气血损失的 ${formatRatioPercent(effect.ratio)}，最低 1 点。${effect.kind === 'physical' ? '同时阻止敌方对自身发动连击。' : ''}`;
    case 'divineRevival':
      return `每次受到致命伤害时，有 ${formatRatioPercent(effect.chance)} 概率复生，恢复至最大气血的 ${formatRatioPercent(effect.hpRatio)}，受可恢复上限和禁复活状态限制。`;
    case 'counter':
      return `受到直接物理攻击并损失气血时，有 ${formatRatioPercent(effect.chance)} 概率反击，伤害系数为普攻的 ${formatRatioPercent(effect.coefficient)}。`;
    case 'critical':
      return `${effect.kind === 'physical' ? '物理' : '法术'}暴击率加 ${formatRatioPercent(effect.chance)}。`;
    case 'regeneration':
      return `在场且存活时，每回合末恢复${effect.resource === 'hp' ? '气血' : '法力'}。回复量为${effect.levelDivisor === 1 ? '自身等级' : `自身等级除以 ${effect.levelDivisor}，向下取整`}。`;
    case 'spellBoost':
      return `造成的法术伤害提高 ${formatRatioPercent(effect.factor - 1)}。`;
    case 'speed':
      return `自身速度${effect.factor >= 1 ? '提高' : '降低'} ${formatRatioPercent(Math.abs(effect.factor - 1))}。`;
  }
}
function beastComboDescription(skill: SkillDef): string | undefined {
  if (!BEAST_COMBO_SKILL_IDS.includes(skill.id)) return;
  const hook = skill.hooks?.find((entry) => entry.on === HookName.AfterHit);
  if (typeof hook?.chance !== 'number') return;
  const effect = BEAST_SKILL_CONTENT.find(
    (entry) => entry.id === skill.id,
  )?.effect;
  if (effect?.type !== 'combo') return;
  return `普通攻击命中后，有 ${formatRatioPercent(hook.chance)} 概率向原目标追加一次普攻；自身所有物理伤害降低 ${formatRatioPercent(1 - effect.physicalFactor)}。遇到反震或高级反震时，连击被阻止。${beastPhysicalPenaltyRule}`;
}
const effectLabels: Record<SkillEffect['type'], string> = {
  invokeSkill: '依规则施展指定神通',
  invokeAttackSkills: '依次施展已学主动攻击技能',
  repeat: '连续触发效果',
  sampleCount: '按随机分配结果结算',
  sampleEffects: '随机选择一组效果',
  withTargets: '对同组目标施加效果',
  chooseEffects: '按首个符合的条件结算',
  modifyFact: '心念流转',
  borrowPassives: '借用被动',
  releaseBorrowedPassives: '归还借用的被动',
  modifyStatusDuration: '调整状态持续',
  modifyStatusStacks: '调整状态层数',
  modifyAttribute: '调整战斗属性',
  advanceStatusTick: '提前结算周期状态',
  splashDamage: '派生溅射伤害',
  modifyCooldown: '调整冷却',
  loseHp: '损失气血',
  physicalHit: '造成物理伤害',
  spellHit: '造成法术伤害',
  fixedHit: '造成固定伤害',
  heal: '治疗气血',
  restoreHp: '恢复气血',
  restoreMp: '恢复法力',
  revive: '复活目标',
  applyStatus: '施加状态',
  removeStatus: '移除状态',
  copyStatus: '复制状态',
  emitMechanic: '触发附加效果',
  dispel: '驱散状态',
  skipNextAction: '下一次行动休息',
  damageMp: '削减法力',
  wound: '造成伤势',
  removeWound: '恢复伤势',
  applyBarrier: '获得护盾',
  damageBarrier: '损毁护盾',
  extendBarrier: '延长护盾',
  modifyStrike: '调整伤害',
  modifyDefenseIgnore: '调整忽视防御',
  modifyHeal: '调整治疗',
  modifyBarrier: '调整护盾',
  modifyWound: '调整伤势',
  setCrit: '必定暴击',
  modifyResource: '调整战斗资源',
  modifyResourceQueue: '调整有序资源',
  changeStatuses: '净化或迁移状态',
  spendHp: '支付气血',
  modifyChance: '调整触发概率',
  surviveFatal: '抵挡致死伤害并保留 1 点气血',
  clearSkipNextAction: '取消休息',
  randomBranch: '随机触发效果',
};

/** Public qualitative preview, deliberately excludes formulas and private runtime state. */
export function combatV6SkillDetails(
  skills: SkillDef[],
  statuses: StatusDef[],
  options: { includeBeastFlavor?: boolean } = {},
) {
  const names = new Map(statuses.map((status) => [status.id, status.name]));
  const statusTraits = (status: StatusDef | undefined): string[] => {
    if (!status) return [];
    const traits: string[] = [];
    if (status.sealScope) traits.push(describeSeal(status.sealScope));
    if (status.blocksRevive) traits.push('无法被复活');
    if (status.interceptHostileAction)
      traits.push(status.interceptDamageAndSealsOnly
        ? '每回合躲避首次直接物理攻击、法术攻击或封印'
        : '每回合抵挡敌方第一次攻击的第一下');
    if (status.breakOnDamage)
      traits.push(
        status.breakOnDamageAbove === undefined
          ? '受到气血伤害后解除'
          : `单次气血伤害超过${status.breakOnDamageAbove}点后解除`,
      );
    for (const modifier of status.modifiers ?? []) {
      const bonus = modifier.sealChanceCeilAdd;
      if (typeof bonus === 'number')
        traits.push(`封印命中率上限 ${bonus > 0 ? '+' : ''}${formatRatioPercent(bonus)}`);
    }
    return traits;
  };
  const describe = (effect: SkillEffect): string => {
    let text = effectLabels[effect.type];
    if (effect.type === EffectType.ApplyStatus) {
      text = `${effect.self ? '自身' : ''}施加「${names.get(effect.statusId) ?? '状态'}」`;
      if (typeof effect.duration === 'number')
        text += `，持续 ${effect.duration} 回合`;
      const traits = statusTraits(
        statuses.find((status) => status.id === effect.statusId),
      );
      if (traits.length) text += `；${traits.join('；')}`;
    } else if (effect.type === EffectType.ApplyBarrier) {
      text = `获得「${effect.name}」护盾`;
    } else if (effect.type === EffectType.RandomBranch) {
      const success = effect.successEffects.map(describe).join('、');
      const failure = effect.failureEffects.map(describe).join('、');
      const chance = typeof effect.chance === 'number' ? `${formatRatioPercent(effect.chance)} 概率` : '有概率';
      text = `${chance}${success}${failure ? `，否则${failure}` : ''}`;
    } else if (effect.type === EffectType.EmitMechanic) {
      text = effect.name;
    }
    return `${effect.when ? '满足条件时：' : ''}${text}`;
  };
  const authoredDescription = (skill: SkillDef): string | undefined => {
    if (!skill.description) return;
    const lines = [skill.description];
    if (skill.requireHpAboveRatio !== undefined)
      lines.push(
        `当前气血须高于${formatRatioPercent(skill.requireHpAboveRatio)}。`,
      );
    if (skill.requireHpBelowRatio !== undefined)
      lines.push(
        `当前气血须低于${formatRatioPercent(skill.requireHpBelowRatio)}。`,
      );
    return lines.join('\n');
  };
  return Object.fromEntries(
    skills.map((skill) => [
      skill.id,
      {
        category: skillDomain(skill) === 'art' ? ('art' as const) : ('spell' as const),
        description:
          authoredDescription(skill) ??
          arts.get(skill.id)?.description ??
          (skill.capture
            ? '尝试收服野生灵兽，气血越低越容易成功；执行时消耗法力，失败仍消耗。'
            : [
                options.includeBeastFlavor === false
                  ? undefined
                  : BEAST_SKILL_CONTENT.find((entry) => entry.id === skill.id)
                      ?.flavorText,
                beastComboDescription(skill) ??
                  beastPassiveDescription(skill) ??
                  ([
                    ...new Set([
                      ...skill.effects.map(describe),
                      ...(skill.successEffects ?? []).map(
                        (effect) => `施放成功后：${describe(effect)}`,
                      ),
                    ]),
                  ].join('；') ||
                    '被动能力，满足条件时触发。'),
              ]
                .filter(Boolean)
                .join('\n')),
      },
    ]),
  );
}
