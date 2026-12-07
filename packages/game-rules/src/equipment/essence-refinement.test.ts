import { describe, expect, it } from 'vitest';
import { CommandType, EffectType, EventType, HookName, SkillTag, StatusCategory, TargetSide } from '@daoyou/combat-core/enums';
import { createBattle } from '@daoyou/combat-core/session';
import { type SkillDef, type StatusDef } from '@daoyou/combat-core/types';
import { createDaoyouRuleset } from '../combat/daoyou/index.js';
import { COMBAT_V6_CHARACTER_BUILD_VERSIONS } from '@daoyou/game-domain/combat';
import { compileDaoEquipmentSpecialLoadoutV1 } from './compiler.js';
import {
  EQUIPMENT_EQUIPMENT_SPECIAL_DATA as data,
  compileEquipmentEssence,
} from '@daoyou/game-content/authoring/equipment';
import { generateDaoEquipmentV2 } from './generator.js';
import { DAO_EQUIPMENT_ESSENCES_V1 } from '@daoyou/game-content/equipment/special';
import { loadEquipmentSpecialPack } from '@daoyou/game-domain/equipment/authoring/special';
import type { DaoEquipmentSlot } from '@daoyou/game-domain/equipment';

const pack = loadEquipmentSpecialPack(data);
const id = (key: string) => `dao_equipment.essence.${key}`;
function item(slot: DaoEquipmentSlot, keys: string[], level = 30) {
  const result = generateDaoEquipmentV2({
    id: slot,
    templateId: `dao_equipment.standard.${slot}.v1`,
    equipmentLevel: level,
    seed: 10,
    createdAt: 'test',
    generatorVersion: 'dao_equipment_generator_v2',
  });
  if (!result.ok) throw new Error('generation');
  return { ...result.instance, essenceIds: keys.map(id), artId: undefined };
}
function passive(key: string, chance?: number): SkillDef {
  const entry = structuredClone(
    pack.essences.find((entry) => entry.id === id(key))!,
  );
  if (chance !== undefined && 'chance' in entry.effect)
    entry.effect.chance = chance;
  const compiled = compileEquipmentEssence(entry).passive;
  if (!compiled) throw new Error('passive');
  return compiled;
}
function battleWith(
  skills: SkillDef[],
  playerPassives: string[],
  attack?: SkillDef,
  seed = 5,
  extraStatuses: StatusDef[] = [],
) {
  return createBattle({
    seed,
    versions: COMBAT_V6_CHARACTER_BUILD_VERSIONS,
    ruleset: createDaoyouRuleset({
      formulas: {
        physicalHitChance: () => 1,
        physicalFluctuationMin: 1,
        physicalFluctuationMax: 1,
        fluctuationMin: 1,
        fluctuationMax: 1,
      },
    }),
    skills: [...skills, ...(attack ? [attack] : [])],
    statusDefs: [
      {
        id: 'ban',
        name: '禁复活',
        kind: 'ban',
        category: StatusCategory.Debuff,
        blocksRevive: true,
      },
      ...extraStatuses,
    ],
    units: [
      {
        id: 'self',
        name: 'self',
        side: 0,
        kind: 'player',
        level: 45,
        passives: playerPassives,
        skills: attack ? [attack.id] : [],
        attrs: {
          hp: 400,
          maxHp: 1000,
          mp: 100,
          maxMp: 100,
          healPower: 500,
          speed: 100,
          physicalAtk: 100,
          magicAtk: 100,
          physicalDef: 0,
          magicDef: 0,
          critRate: 0,
          spellCritRate: 0,
        },
      },
      {
        id: 'foe',
        name: 'foe',
        side: 1,
        kind: 'player',
        attrs: {
          hp: 10000,
          maxHp: 10000,
          speed: 1,
          physicalAtk: 100,
          critRate: 0,
        },
      },
    ],
  });
}

describe('器蕴精修', () => {
  it('双器蕴不重复，腰带归元激昂共存，部位限制生效', () => {
    expect(
      compileDaoEquipmentSpecialLoadoutV1(
        { belt: item('belt', ['guiyuan', 'jiangang']) },
        100,
      ).ok,
    ).toBe(true);
    expect(
      compileDaoEquipmentSpecialLoadoutV1(
        { weapon: item('weapon', ['guiyuan']) },
        100,
      ).ok,
    ).toBe(false);
    expect(
      compileDaoEquipmentSpecialLoadoutV1(
        { head: item('head', ['huming']) },
        100,
      ).ok,
    ).toBe(false);
    expect(
      compileDaoEquipmentSpecialLoadoutV1(
        { necklace: item('necklace', ['chengnian', 'chengnian']) },
        100,
      ).ok,
    ).toBe(false);
  });
  it('同类面板叠加，战意折扣作用于器诀，并拒绝互斥器蕴', () => {
    const loadout = {
      weapon: { ...item('weapon', ['cangfeng'], 90), artId: 'dao_equipment.art.huiyuan' },
      head: item('head', ['cangfeng'], 90),
      belt: item('belt', ['jiangang', 'guiyuan'], 90),
    };
    const result = compileDaoEquipmentSpecialLoadoutV1(loadout, 180);
    if (!result.ok) throw new Error('道装编译失败');
    expect(result.projection.panel).toContainEqual({ attr: 'critRate', value: 0.06 });
    expect(result.projection.rageGainFactor).toBe(1.25);
    expect(result.projection.skillOverrides[0].resourceCosts?.[0].amount).toBe(24);

    const essenceDefs = DAO_EQUIPMENT_ESSENCES_V1.map((entry) => ({
      ...entry,
      conflictGroup: 'exclusive',
    }));
    expect(compileDaoEquipmentSpecialLoadoutV1(loadout, 180, { essenceDefs }).ok).toBe(false);
  });
  it('护命恢复30%最大气血，独立死亡可再次触发，同一次不重复回复', () => {
    const p = passive('huming', 1);
    const battle = battleWith([p], [p.id]);
    for (let i = 0; i < 2; i++) {
      battle.unit('self').attrs.hp = 0;
      battle.hooks.emit(HookName.OnFatal, {
        target: battle.unit('self'),
        source: battle.unit('foe'),
      });
      expect(battle.unit('self').attrs.hp).toBe(300);
      battle.hooks.emit(HookName.OnFatal, { target: battle.unit('self') });
      expect(battle.unit('self').attrs.hp).toBe(300);
    }
    expect(
      battle.log().filter((event) => event.type === EventType.UnitRevived),
    ).toHaveLength(2);
  });
  it('禁复活阻断护命，零概率不会触发', () => {
    for (const chance of [0, 1]) {
      const p = passive('huming', chance);
      const battle = battleWith([p], [p.id]);
      if (chance === 1) battle.applyStatus('self', 'ban', 3);
      battle.unit('self').attrs.hp = 0;
      battle.hooks.emit(HookName.OnFatal, { target: battle.unit('self') });
      expect(battle.unit('self').attrs.hp).toBe(0);
    }
  });
  it('封禁器蕴贡献固定3个百分点且仍遵守封印公式上下限', () => {
    const battle = battleWith([], []);
    const source = battle.unit('self');
    const target = battle.unit('foe');
    const formula = createDaoyouRuleset().formulas.sealHitChance;
    const pojing = DAO_EQUIPMENT_ESSENCES_V1.find(
      (entry) => entry.id === id('pojin'),
    )!;
    const dinghun = DAO_EQUIPMENT_ESSENCES_V1.find(
      (entry) => entry.id === id('dinghun'),
    )!;
    expect(pojing.passive?.modifiers?.[0].sealChanceAdd).toBe(0.03);
    expect(dinghun.passive?.modifiers?.[0].sealResistanceAdd).toBe(0.03);
    for (const level of [45, 150]) {
      source.level = target.level = level;
      const baseline = formula(source, target, level);
      expect(formula(source, target, level, undefined, 0.03) - baseline).toBeCloseTo(0.03);
      expect(baseline - formula(source, target, level, undefined, -0.03)).toBeCloseTo(0.03);
    }
    source.level = target.level = 45;
    expect(formula(source, target, 45, undefined, 1)).toBeGreaterThan(0.94);
    expect(formula(source, target, 45, undefined, 1)).toBeLessThanOrEqual(0.95);
  });
});

describe('新增器蕴', () => {
  const essence = (key: string) =>
    DAO_EQUIPMENT_ESSENCES_V1.find((entry) => entry.id === id(key))!;
  const hitsOf = (battle: ReturnType<typeof battleWith>) =>
    battle.log().filter((event) => event.type === EventType.Hit && event.sourceId === 'self');

  it('连珠按普攻域复核首次命中后新施加的封印', () => {
    for (const [sealScope, hits] of [
      ['attack', 1],
      ['attackAndSkills', 1],
      ['all', 1],
      ['skills', 2],
      ['arts', 2],
    ] as const) {
      const skill = passive('lianzhu', 1);
      const battle = battleWith([skill], [skill.id], undefined, 5, [
        { id: 'seal', kind: 'seal', name: '封印', sealScope },
      ]);
      battle.hooks.on(HookName.AfterStrike, (hook) => {
        if (hook.source?.id === 'self')
          battle.applyStatus('self', 'seal', 2, 'foe');
      });
      battle.submit('self', { type: CommandType.Attack, target: 'foe' });
      battle.submit('foe', { type: CommandType.Defend });
      battle.lockAndResolve();
      expect(hitsOf(battle)).toHaveLength(hits);
    }
  });

  it('余温先提高治疗基数，同泽按基数的20%回哺并受减疗约束', () => {
    const heal: SkillDef = {
      id: 'heal',
      name: '疗',
      tags: [SkillTag.Spell],
      targeting: { side: TargetSide.Ally, count: 1 },
      effects: [{ type: EffectType.Heal, power: '100', fixedBase: true }],
    };
    const fight = (keys: string[], reduced?: 'ally' | 'self') => {
      const skills = keys.map((key) => essence(key).passive!);
      const battle = createBattle({
        seed: 1,
        versions: COMBAT_V6_CHARACTER_BUILD_VERSIONS,
        ruleset: createDaoyouRuleset(),
        skills: [...skills, heal],
        statusDefs: [{ id: 'less', name: '减疗', kind: 'less', category: StatusCategory.Debuff, healTaken: 0.5 }],
        units: [
          {
            id: 'self', name: 'self', side: 0, kind: 'player', level: 20,
            passives: skills.map((skill) => skill.id), skills: ['heal'],
            attrs: { hp: 100, maxHp: 1000, speed: 20, healPower: 0 },
          },
          {
            id: 'ally', name: 'ally', side: 0, kind: 'player', level: 20,
            attrs: { hp: 100, maxHp: 1000, speed: 1 },
          },
          {
            id: 'foe', name: 'foe', side: 1, kind: 'player', level: 20,
            attrs: { hp: 100, maxHp: 100, speed: 1 },
          },
        ],
      });
      if (reduced) battle.applyStatus(reduced, 'less', 3, 'foe');
      battle.submit('self', { type: CommandType.Skill, skillId: 'heal', targets: ['ally'] });
      battle.submit('ally', { type: CommandType.Defend });
      battle.submit('foe', { type: CommandType.Defend });
      battle.lockAndResolve();
      return battle;
    };
    expect(fight(['yuwen']).unit('ally').attrs.hp).toBe(210);
    expect(fight(['yuwen'], 'ally').unit('ally').attrs.hp).toBe(155);
    const echoed = fight(['yuwen', 'tongze']);
    expect(echoed.unit('ally').attrs.hp).toBe(210);
    expect(echoed.unit('self').attrs.hp).toBe(122);
    expect(fight(['tongze'], 'self').unit('self').attrs.hp).toBe(110);
  });
});
