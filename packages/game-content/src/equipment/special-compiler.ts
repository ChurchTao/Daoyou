import { BUILTIN_SKILL_ID } from '@daoyou/combat-core/constants';
import { DamageKind, DamageOrigin, EffectType, HookAim, HookName, SkillTag, StatusCategory, StatusHit, TargetSide } from '@daoyou/combat-core/enums';
import { type SkillDef } from '@daoyou/combat-core/types';
import { DAO_RAGE_PASSIVE_ID, DAO_RAGE_RESOURCE_ID } from '@daoyou/game-domain/equipment';
import type { EquipmentSpecialPack } from '@daoyou/game-domain/equipment/authoring/special';
import type { DaoEquipmentEssenceDefV1 } from '@daoyou/game-domain/equipment';

export function compileEquipmentEssence(
  entry: EquipmentSpecialPack['essences'][number],
): DaoEquipmentEssenceDefV1 {
  const { effect, ...entryIdentity } = entry;
  const values: Record<string, number> = {};
  for (const [key, value] of Object.entries(effect)) {
    if (typeof value !== 'number') continue;
    values[key] = value;
    values[`${key}Abs`] = Math.abs(value);
    values[`${key}Percent`] = Number((value * 100).toFixed(6));
  }
  const identity = {
    ...entryIdentity,
    description: entry.description.replace(/\{(\w+)\}/g, (_, key: string) => {
      if (!(key in values)) throw new Error(`${entry.id}: 未知文案参数 ${key}`);
      return String(values[key]);
    }),
  };
  const passive: SkillDef = {
    id: `${entry.id}.passive`,
    name: entry.name,
    tags: [SkillTag.Passive],
    targeting: { side: TargetSide.Self },
    effects: [],
  };
  switch (effect.type) {
    case 'panelAdd':
      return {
        ...identity,
        panel: [{ attr: effect.attribute, mode: 'add', value: effect.value }],
      };
    case 'requiredStageOffset':
      return { ...identity, requiredStageOffset: effect.value };
    case 'sealChance':
      return {
        ...identity,
        passive: {
          ...passive,
          modifiers: [
            effect.side === 'hit'
              ? { sealChanceAdd: effect.value }
              : { sealResistanceAdd: effect.value },
          ],
        },
      };
    case 'antiCrit':
    case 'defenseIgnore':
      return {
        ...identity,
        passive: {
          ...passive,
          hooks: [
            {
              on:
                effect.type === 'antiCrit'
                  ? HookName.OnCritRoll
                  : HookName.OnDefenseIgnoreCalc,
              ...(effect.type === 'antiCrit'
                ? { targetIsSelf: true }
                : { sourceIsSelf: true }),
              requireKind:
                effect.kind === 'physical'
                  ? DamageKind.Physical
                  : DamageKind.Spell,
              effects: [
                {
                  type:
                    effect.type === 'antiCrit'
                      ? EffectType.ModifyChance
                      : EffectType.ModifyDefenseIgnore,
                  add:
                    effect.type === 'antiCrit' ? -effect.value : effect.value,
                },
              ],
            },
          ],
        },
      };
    case 'mpWaiver':
      return {
        ...identity,
        passive: { ...passive, innate: { mpCostWaiverChance: effect.chance } },
      };
    case 'regeneration':
      return {
        ...identity,
        passive: {
          ...passive,
          hooks: [
            {
              on: HookName.OnRoundEnd,
              aim: HookAim.Self,
              when: { sourceStanding: true },
              effects: [
                {
                  type: EffectType.RestoreHp,
                  power: `floor(source.level * ${effect.levelRatio})`,
                },
              ],
            },
          ],
        },
      };
    case 'revival':
      return {
        ...identity,
        passive: {
          ...passive,
          hooks: [
            {
              on: HookName.OnFatal,
              targetIsSelf: true,
              aim: HookAim.Self,
              when: { sourceHpRatioBelow: 0.000001 },
              chance: effect.chance,
              effects: [{ type: EffectType.Revive, hpRatio: effect.hpRatio }],
            },
          ],
        },
      };
    case 'attackMpRestore':
      return {
        ...identity,
        passive: {
          ...passive,
          hooks: [
            {
              on: HookName.AfterHit,
              sourceIsSelf: true,
              requireKind: DamageKind.Physical,
              aim: HookAim.Self,
              when: { skillIds: [BUILTIN_SKILL_ID.Attack] },
              effects: [
                {
                  type: EffectType.RestoreMp,
                  power: `floor(hpDamage * ${effect.ratio})`,
                },
              ],
            },
          ],
        },
      };
    case 'attackFollowUp':
      return {
        ...identity,
        passive: {
          ...passive,
          hooks: [
            {
              on: HookName.AfterHit,
              followUpCommand: 'attack',
              sourceIsSelf: true,
              requireKind: DamageKind.Physical,
              chance: effect.chance,
              limitConsumption: 'onAttempt',
              aim: HookAim.HookTarget,
              when: {
                skillIds: [BUILTIN_SKILL_ID.Attack],
                oncePerRound: true,
              },
              effects: [
                {
                  type: EffectType.Strike,
                  kind: DamageKind.Physical,
                  resultFactors: [effect.factor],
                  critMultiplier: 1,
                },
              ],
            },
          ],
        },
      };
    case 'roundStartCleanse':
      return {
        ...identity,
        passive: {
          ...passive,
          hooks: [
            {
              on: HookName.OnRoundStart,
              aim: HookAim.Self,
              chance: effect.chance,
              when: { sourceRemovableControl: true },
              effects: [
                {
                  type: EffectType.ChangeStatuses, guard: 'group', fallbackSelf: true,
                  selection: { match: { categories: [StatusCategory.Control], dispellable: true, excludeStatusFlags: ['blocksRevive'] },
                    order: 'category', maxCount: 1 },
                  change: { operation: 'remove', matchReplacement: true },
                },
              ],
            },
          ],
        },
      };
    case 'sealMissRage':
      return {
        ...identity,
        passive: {
          ...passive,
          hooks: [
            {
              on: HookName.OnStatusResolved,
              sourceIsSelf: true,
              aim: HookAim.Self,
              when: {
                statusHit: StatusHit.Seal,
                statusResults: ['miss'],
              },
              effects: [
                {
                  type: EffectType.ModifyResource,
                  resourceId: DAO_RAGE_RESOURCE_ID,
                  amount: effect.amount,
                },
              ],
            },
          ],
        },
      };
    case 'lowHpTaken':
      return {
        ...identity,
        passive: {
          ...passive,
          modifiers: [
            {
              allDamageTakenBonus: -effect.reduction,
              when: { sourceHpRatioBelow: effect.threshold },
            },
          ],
        },
      };
    case 'barrierGain':
      return {
        ...identity,
        passive: {
          ...passive,
          hooks: [
            {
              on: HookName.OnBarrierCalc,
              targetIsSelf: true,
              effects: [
                {
                  type: EffectType.ModifyBarrier,
                  factor: Number((1 + effect.factor).toFixed(6)),
                },
              ],
            },
          ],
        },
      };
    case 'mpRegen':
      return {
        ...identity,
        passive: {
          ...passive,
          hooks: [
            {
              on: HookName.OnRoundEnd,
              aim: HookAim.Self,
              when: { sourceStanding: true },
              effects: [
                {
                  type: EffectType.RestoreMp,
                  power: `floor(source.maxMp * ${effect.maxRatio})`,
                },
              ],
            },
          ],
        },
      };
    case 'healDealt':
      return {
        ...identity,
        passive: { ...passive, innate: { healDealtAdd: effect.factor } },
      };
    case 'allyHealEcho':
      return {
        ...identity,
        passive: {
          ...passive,
          hooks: [
            {
              on: HookName.OnHealCalc,
              sourceIsSelf: true,
              aim: HookAim.Self,
              when: { targetOtherAlly: true },
              effects: [
                {
                  type: EffectType.Heal,
                  power: `floor(healBase * ${effect.ratio})`,
                  fixedBase: true,
                },
              ],
            },
          ],
        },
      };
    case 'defendRage':
      return {
        ...identity,
        passive: {
          ...passive,
          hooks: [
            {
              on: HookName.AfterDefend,
              sourceIsSelf: true,
              aim: HookAim.Self,
              effects: [
                {
                  type: EffectType.ModifyResource,
                  resourceId: DAO_RAGE_RESOURCE_ID,
                  amount: effect.amount,
                },
              ],
            },
          ],
        },
      };
    case 'artRageRefund':
      return {
        ...identity,
        passive: {
          ...passive,
          hooks: [
            {
              on: HookName.AfterAction,
              sourceIsSelf: true,
              aim: HookAim.Self,
              when: { skillTags: [SkillTag.Art] },
              effects: [
                {
                  type: EffectType.ModifyResource,
                  resourceId: DAO_RAGE_RESOURCE_ID,
                  amount: `floor(resourceCost * ${effect.ratio})`,
                },
              ],
            },
          ],
        },
      };
    case 'openingRage':
      return { ...identity, rageInitialAdd: effect.amount };
    case 'primarySpeedDamage':
      return {
        ...identity,
        passive: {
          ...passive,
          modifiers: (
            [DamageKind.Physical, DamageKind.Spell, DamageKind.Fixed] as const
          ).map((kind) => ({
            damageResultFactor: Number((1 + effect.factor).toFixed(6)),
            when: {
              requireKind: kind,
              targetSlot: 'primary' as const,
              expression: 'effective.speed > targetEffective.speed',
              ...(kind === DamageKind.Fixed
                ? { damageOrigins: [DamageOrigin.ActionDirect] }
                : {}),
            },
          })),
        },
      };
    case 'dodgeChance':
      return {
        ...identity,
        passive: {
          ...passive,
          hooks: [
            {
              on: HookName.OnHitRoll,
              targetIsSelf: true,
              requireKind: DamageKind.Physical,
              effects: [{ type: EffectType.ModifyChance, add: -effect.value }],
            },
          ],
        },
      };
    case 'firstLowHpSpeed': {
      const statusId = `dao_equipment.status.${entry.id.slice('dao_equipment.essence.'.length)}`;
      return {
        ...identity,
        statusDefs: [
          {
            id: statusId,
            name: entry.name,
            description: `速度提高基础速度的 ${Number((effect.factor * 100).toFixed(6))}%，向下取整。`,
            kind: entry.id,
            category: StatusCategory.Buff,
            dispelClass: 'art',
            priority: effect.factor,
            expireSameRound: true,
            extendable: false,
            speedMod: `floor(target.speed * ${effect.factor})`,
          },
        ],
        passive: {
          ...passive,
          hooks: [
            {
              on: HookName.AfterDamage,
              targetIsSelf: true,
              aim: HookAim.Self,
              when: {
                oncePerBattle: true,
                expression: `if(source.hp / source.maxHp < ${effect.threshold}, if((source.hp + hpDamage) / source.maxHp >= ${effect.threshold}, 1, 0), 0)`,
              },
              effects: [
                {
                  type: EffectType.ApplyStatus,
                  statusId,
                  duration: effect.duration,
                },
              ],
            },
          ],
        },
      };
    }
    case 'rageGain':
      return {
        ...identity,
        resourceGainFactors: { [DAO_RAGE_RESOURCE_ID]: effect.factor },
      };
    case 'rageCost':
      return {
        ...identity,
        resourceCostFactors: { [DAO_RAGE_RESOURCE_ID]: effect.factor },
      };
  }
}

export function compileRageGainPassive(
  factor: number,
  rule: EquipmentSpecialPack['rageGain'],
): SkillDef {
  const excited = factor > 1;
  return {
    id: excited ? DAO_RAGE_PASSIVE_ID.Excited : DAO_RAGE_PASSIVE_ID.Base,
    name: excited ? '激昂战意' : '战意积蓄',
    tags: [SkillTag.Passive],
    targeting: { side: TargetSide.Self },
    effects: [],
    hooks: [
      {
        on: HookName.OnDamageReceived,
        targetIsSelf: true,
        aim: HookAim.Self,
        effects: [
          {
            type: EffectType.ModifyResource,
            resourceId: DAO_RAGE_RESOURCE_ID,
            amount: `floor(min(100, floor(floor(hpDamage / target.maxHp * ${rule.damagePercentScale}) * ${factor})) * hitResourceFactor)`,
          },
        ],
      },
    ],
  };
}
