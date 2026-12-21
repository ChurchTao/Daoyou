import { skillDomain } from '@daoyou/combat-core/seal';
import { describeSeal } from './seal-description.js';
import { EffectType } from '@daoyou/combat-core/enums';
import type {
  SkillDef,
  SkillEffect,
  StatusDef,
} from '@daoyou/combat-core/types';
import { combatStatusTerm } from '@daoyou/game-content/combat/terms';
import { BEAST_SKILL_CONTENT } from '@daoyou/game-content/beasts';
import { DAO_EQUIPMENT_ARTS_V1 } from '@daoyou/game-content/equipment/special';
import { formatRatioPercent } from '../presentation/numbers.js';

const arts = new Map(DAO_EQUIPMENT_ARTS_V1.map((art) => [art.skill.id, art]));
const beasts = new Map(BEAST_SKILL_CONTENT.map(skill => [skill.id, skill]));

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
  depleteHp: '耗尽气血',
  loseHp: '损失气血',
  strike: '造成伤害',
  heal: '[[治疗]]气血',
  restoreHp: '恢复气血',
  restoreMp: '恢复法力',
  revive: '复活目标',
  applyStatus: '施加状态',
  emitMechanic: '触发附加效果',
  damageMp: '削减法力',
  wound: '造成伤势',
  removeWound: '恢复伤势',
  applyBarrier: '获得[[护盾]]',
  damageBarrier: '损毁[[护盾]]',
  extendBarrier: '延长[[护盾]]',
  modifyStrike: '调整伤害',
  modifyDefenseIgnore: '调整忽视防御',
  modifyHeal: '调整[[治疗]]',
  modifyBarrier: '调整[[护盾]]',
  modifyWound: '调整伤势',
  setCrit: '必定暴击',
  modifyResource: '调整战斗资源',
  modifyResourceQueue: '调整有序资源',
  changeStatuses: '净化或迁移状态',
  spendHp: '支付气血',
  modifyChance: '调整触发概率',
  surviveFatal: '抵挡致死伤害并保留 1 点气血',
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
        ? '每回合躲避首次直接物理攻击、法术攻击或[[封印]]'
        : '每回合抵挡敌方首次攻击的第1段');
    if (status.breakOnDamage)
      traits.push(
        status.breakOnDamageAbove === undefined
          ? '受到气血伤害后解除'
          : `单次气血伤害超过${status.breakOnDamageAbove}点后解除`,
      );
    for (const modifier of status.modifiers ?? []) {
      const bonus = modifier.sealChanceCeilAdd;
      if (typeof bonus === 'number')
        traits.push(`[[封印]]命中率上限 ${bonus > 0 ? '+' : ''}${formatRatioPercent(bonus)}`);
    }
    return traits;
  };
  const describe = (effect: SkillEffect): string => {
    let text = effectLabels[effect.type];
    if (effect.type === EffectType.Strike) {
      text = { physical: '造成[[物理伤害]]', spell: '造成[[法术伤害]]', fixed: '造成[[固定伤害]]' }[effect.kind];
    } else if (effect.type === EffectType.ApplyStatus) {
      const name = combatStatusTerm(effect.statusId)
        ? `[[${effect.statusId}]]`
        : names.get(effect.statusId) ?? '状态';
      text = `${effect.self ? '自身' : ''}施加「${name}」`;
      if (typeof effect.duration === 'number')
        text += `，持续${effect.duration}回合`;
      const traits = statusTraits(
        statuses.find((status) => status.id === effect.statusId),
      );
      if (traits.length) text += `；${traits.join('；')}`;
    } else if (effect.type === EffectType.ChangeStatuses) {
      if (effect.change?.operation === 'copy') text = '复制状态';
      else if (effect.change?.operation === 'remove' && effect.change.reason === 'consumed') text = '移除状态';
      else if (effect.guard === 'group' || effect.guard === 'target') text = '[[驱散]]状态';
    } else if (effect.type === EffectType.ApplyBarrier) {
      text = `获得「${effect.name}」[[护盾]]`;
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
          (authoredDescription(skill) ??
          arts.get(skill.id)?.description ??
          (skill.capture
            ? '尝试收服野生灵兽，气血越低越容易成功；执行时消耗法力，失败仍消耗。'
            : [
                options.includeBeastFlavor === false
                  ? undefined
                  : beasts.get(skill.id)?.flavorText,
                beasts.get(skill.id)?.effectDescription ??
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
                .join('\n'))) +
          (skill.targetCooldownRounds ? `同一目标${skill.targetCooldownRounds}回合内只能接受一次。` : ''),
      },
    ]),
  );
}
