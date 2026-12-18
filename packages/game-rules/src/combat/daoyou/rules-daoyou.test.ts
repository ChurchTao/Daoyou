import { COMBAT_V6_TRAINING_SKILLS_V1 } from '@daoyou/game-content/combat/training';
import { placeBarrierInstance } from '@daoyou/combat-core/units';
import { describe, expect, it } from 'vitest';
import { COMBAT_V6_BASE_PROJECTION_VERSIONS } from '@daoyou/game-domain/combat';
import {
  CommandType,
  DamageOrigin,
  EffectType,
  FormulaFamily,
  SkillTag,
  TargetMode,
  TargetSide,
  UnitKind,
  createBattle,
  createUnit,
  type LineupUnit,
  type SkillDef,
} from '@daoyou/combat-core';
import {
  baseDamage,
  daoyouDeterministicRuleset,
  daoyouFormulas,
  physicalBase,
  splashFactor,
} from './index.js';

function lineup(
  overrides: Partial<LineupUnit> & Pick<LineupUnit, 'id' | 'side'>,
): LineupUnit {
  return {
    name: overrides.id,
    kind: UnitKind.Npc,
    level: 0,
    attrs: { hp: 100, speed: 10, physicalAtk: 20, physicalDef: 5 },
    ...overrides,
  };
}

function unit(
  attrs: LineupUnit['attrs'],
  level = 0,
  kind: LineupUnit['kind'] = UnitKind.Npc,
) {
  return createUnit(lineup({ id: 'unit', side: 0, kind, level, attrs }), 0);
}

describe('Daoyou formulas', () => {
  it('uses the physical broken and unbroken defense formulas', () => {
    expect(physicalBase(20, 5)).toBeCloseTo(16.6);
    expect(physicalBase(20, 18)).toBeCloseTo(3.6);
    expect(physicalBase(1000, 960)).toBeCloseTo(120);
    expect(physicalBase(1000, 972)).toBeCloseTo(108);
    expect(physicalBase(1000, 1500)).toBeCloseTo(108);
    expect(physicalBase(0, 0)).toBe(1);
    expect(physicalBase(5, 20)).toBe(1);
  });

  it('applies spell school terms and splash before cultivation', () => {
    const source = unit({
      hp: 100,
      speed: 10,
      physicalAtk: 1,
      physicalDef: 0,
      magicAtk: 100,
      spellCultivate: 5,
    });
    const target = unit({
      hp: 100,
      speed: 10,
      physicalAtk: 1,
      physicalDef: 0,
      magicDef: 20,
      resistSpellCultivate: 0,
    });

    expect(splashFactor({ perTarget: 0.1, floor: 0.5 }, 5)).toBe(0.5);
    expect(
      baseDamage({
        family: FormulaFamily.Spell,
        kind: 'spell',
        source,
        target,
        coeff: 1,
        power: 20,
        fury: false,
        skillLevel: 10,
        schoolTerm: { linear: 2 },
        splash: { perTarget: 0.1, floor: 0.5 },
        targetCount: 5,
      }),
    ).toBe(72);
  });

  it('uses point-based hit and linear seal cultivation before the probability soft bounds', () => {
    const source = unit(
      {
        hp: 100,
        speed: 10,
        physicalAtk: 1,
        physicalDef: 0,
        hit: 90,
        sealHit: 0,
        spellCultivate: 60,
      },
      50,
    );
    const target = unit(
      {
        hp: 100,
        speed: 10,
        physicalAtk: 1,
        physicalDef: 0,
        dodge: 10,
        sealResist: 0,
        resistSpellCultivate: 0,
      },
      50,
    );

    expect(daoyouFormulas.normalAttackHitChance(source, target)).toBe(0.9);
    expect(daoyouFormulas.sealHitChance(source, target, 50)).toBeCloseTo(
      (75 + 20 * (1 - Math.exp(-1.5))) / 100,
    );
    source.attrs.hit = -1000;
    expect(daoyouFormulas.normalAttackHitChance(source, target)).toBe(0.45);
    source.attrs.hit = 1000;
    expect(daoyouFormulas.normalAttackHitChance(source, target)).toBe(1);
    source.attrs.spellCultivate = 0;
    target.attrs.resistSpellCultivate = 60;
    expect(daoyouFormulas.sealHitChance(source, target, 50)).toBeCloseTo(
      (20 + 10 * Math.exp(-2.5)) / 100,
    );
    source.attrs.sealHit = 1000;
    // 55% 底率 - 50 个百分点修炼差 + 100 个百分点封命，再进入软上限。
    expect(daoyouFormulas.sealHitChance(source, target, 50)).toBeCloseTo(
      (75 + 20 * (1 - Math.exp(-1.5))) / 100, 8,
    );
    expect(daoyouFormulas.sealHitChance(source, target, 50)).toBeLessThan(0.95);
  });

  it('keeps seal chance continuous at 30 and 75 percent and puts additive modifiers before the soft ceiling', () => {
    const source = unit({ hp: 100, speed: 10 }, 90);
    const target = unit({ hp: 100, speed: 10 }, 90);
    for (const boundary of [30, 75]) {
      expect(
        daoyouFormulas.sealHitChance(source, target, 90, boundary),
      ).toBeCloseTo(boundary / 100);
      const below = daoyouFormulas.sealHitChance(
        source,
        target,
        90,
        boundary - 0.001,
      );
      const above = daoyouFormulas.sealHitChance(
        source,
        target,
        90,
        boundary + 0.001,
      );
      expect(boundary / 100 - below).toBeCloseTo(0.00001, 7);
      expect(above - boundary / 100).toBeCloseTo(0.00001, 7);
    }
    expect(
      daoyouFormulas.sealHitChance(source, target, 90, 75, 0.2),
    ).toBeCloseTo((75 + 20 * (1 - Math.exp(-1))) / 100);
  });
});

describe('Daoyou ruleset integration', () => {
  it('训练击倒直接耗尽剩余气血，不受抗法修炼和护盾影响', () => {
    const skill = COMBAT_V6_TRAINING_SKILLS_V1.find(skill => skill.id === 'combat.training.skill.execute')!;
    const battle = createBattle({
      seed: 1, versions: COMBAT_V6_BASE_PROJECTION_VERSIONS, ruleset: daoyouDeterministicRuleset,
      skills: [skill], units: [
        lineup({ id: 'source', side: 0, skills: [skill.id] }),
        lineup({ id: 'target', side: 1, kind: UnitKind.Player, attrs: { hp: 800, maxHp: 1000, resistSpellCultivate: 60 } }),
      ],
    });
    placeBarrierInstance(battle.unit('target'), { id: 'wall', name: '盾', kind: 'test', current: 2000,
      remainingRounds: 3, appliedRound: 1, sourceId: 'target' });
    battle.submit('source', { type: 'skill', skillId: skill.id, targets: ['target'] });
    battle.submit('target', { type: 'defend' });
    battle.lockAndResolve();
    expect(battle.unit('target').attrs.hp).toBe(0);
    expect(battle.log().filter(event => event.type === 'damage')).toMatchObject([{ amount: 800 }]);
  });

  it('固伤默认不吃修炼，仅显式法修点数在加算后封顶', () => {
    for (const { attack, defense, expected, ...metadata } of [
      { attack: 60, defense: 0, expected: 1000 },
      { attack: 0, defense: 60, expected: 1000 },
      { attack: 60, defense: 60, expected: 1000 },
      { attack: 60, defense: 0, spellCultivationCap: 2000, expected: 1125 },
      { attack: 60, defense: 0, spellCultivationCap: 1050, expected: 1050 },
      { attack: 0, defense: 60, spellCultivationCap: 2000, expected: 875 },
      { attack: 60, defense: 0, percentageDamage: true, expected: 1000 },
      {
        attack: 60,
        defense: 0,
        origin: DamageOrigin.HookDerived,
        expected: 1000,
      },
    ]) {
      const skill: SkillDef = {
        id: 'test-fixed',
        name: '测试固伤',
        tags: [SkillTag.Spell],
        targeting: {
          side: TargetSide.Enemy,
          mode: TargetMode.Explicit,
          count: 1,
        },
        effects: [{ type: EffectType.Strike, kind: 'fixed', power: 1000, ...metadata }],
      };
      const battle = createBattle({
        seed: 1,
        versions: COMBAT_V6_BASE_PROJECTION_VERSIONS,
        ruleset: daoyouDeterministicRuleset,
        skills: [skill],
        units: [
          lineup({
            id: 'source',
            side: 0,
            skills: [skill.id],
            attrs: { hp: 10000, speed: 20, spellCultivate: attack },
          }),
          lineup({
            id: 'target',
            side: 1,
            attrs: {
              hp: 10000,
              speed: 1,
              magicDef: 99999,
              resistSpellCultivate: defense,
            },
          }),
        ],
      });
      battle.submit('source', {
        type: CommandType.Skill,
        skillId: skill.id,
        targets: ['target'],
      });
      battle.submit('target', { type: CommandType.Defend });
      battle.lockAndResolve();
      expect(battle.unit('target').attrs.hp).toBe(10000 - expected);
    }
  });
  it.each([[300, 0, 650], [0, 300, 800], [300, 300, 950]])('减伤前附加 %i、减伤后附加 %i 仍只结算一次', (before, after, expected) => {
    const skill: SkillDef = {
      id: 'test.add', name: '附伤', tags: ['spell'], targeting: { side: 'enemy' },
      effects: [{ type: 'strike', kind: 'spell', power: 1000, resultAddBeforeMitigation: before }],
      hooks: [{ on: 'onHitCalc', sourceIsSelf: true, useCurrentAction: true,
        effects: [{ type: 'modifyStrike', finalAdd: after }] }],
    };
    const battle = createBattle({
      seed: 1, versions: COMBAT_V6_BASE_PROJECTION_VERSIONS, ruleset: daoyouDeterministicRuleset,
      skills: [skill], statusDefs: [{ id: 'ward', kind: 'ward', name: '减伤', damageTakenSpell: 0.5 }],
      units: [
        lineup({ id: 'source', side: 0, skills: [skill.id] }),
        lineup({ id: 'target', side: 1, attrs: { hp: 2000, speed: 1 } }),
      ],
    });
    battle.applyStatus('target', 'ward', 3, 'target');
    battle.submit('source', { type: 'skill', skillId: skill.id, targets: ['target'] });
    battle.submit('target', { type: 'defend' });
    battle.lockAndResolve();
    expect(battle.log().flatMap(event => event.type === 'damage' ? [event.amount] : [])).toEqual([expected]);
  });

  it('applies fury, critical hit, deterministic fluctuation, and defend in order', () => {
    const battle = createBattle({
      seed: 1,
      versions: COMBAT_V6_BASE_PROJECTION_VERSIONS,
      ruleset: daoyouDeterministicRuleset,
      units: [
        lineup({
          id: 'attacker',
          side: 0,
          attrs: {
            hp: 500,
            speed: 20,
            physicalAtk: 100,
            physicalDef: 0,
            hit: 1000,
            critRate: 1,
            physicalFuryRate: 1,
          },
        }),
        lineup({
          id: 'defender',
          side: 1,
          attrs: {
            hp: 500,
            speed: 1,
            physicalAtk: 1,
            physicalDef: 20,
            dodge: 0,
          },
        }),
      ],
    });
    battle.submit('attacker', { type: CommandType.Attack, target: 'defender' });
    battle.submit('defender', { type: CommandType.Defend });
    battle.lockAndResolve();

    expect(battle.unit('defender').attrs.hp).toBe(358);
    expect(battle.log()).toContainEqual({
      type: 'hit',
      sourceId: 'attacker',
      targetId: 'defender',
      kind: 'physical',
      crit: true,
      fury: true,
    });
    expect(daoyouDeterministicRuleset.formulas).toMatchObject({
      fluctuationMin: 1,
      fluctuationMax: 1,
      physicalFluctuationMin: 1,
      physicalFluctuationMax: 1,
    });
  });

  it('treats players as downed and pets or npcs as dead', () => {
    for (const kind of [UnitKind.Pet, UnitKind.Npc]) {
      const battle = createBattle({
        seed: 1,
        versions: COMBAT_V6_BASE_PROJECTION_VERSIONS,
        ruleset: daoyouDeterministicRuleset,
        units: [
          lineup({
            id: 'attacker',
            side: 0,
            attrs: { hp: 100, speed: 20, physicalAtk: 100, physicalDef: 0 },
          }),
          lineup({
            id: 'target',
            side: 1,
            kind,
            attrs: { hp: 10, speed: 1, physicalAtk: 1, physicalDef: 0 },
          }),
        ],
      });
      battle.lockAndResolve();
      expect(battle.unit('target').flags.dead).toBe(true);
    }

    const playerBattle = createBattle({
      seed: 1,
      versions: COMBAT_V6_BASE_PROJECTION_VERSIONS,
      ruleset: daoyouDeterministicRuleset,
      units: [
        lineup({
          id: 'attacker',
          side: 0,
          attrs: { hp: 100, speed: 20, physicalAtk: 100, physicalDef: 0 },
        }),
        lineup({
          id: 'target',
          side: 1,
          kind: UnitKind.Player,
          attrs: { hp: 10, speed: 1, physicalAtk: 1, physicalDef: 0 },
        }),
      ],
    });
    playerBattle.lockAndResolve();
    expect(playerBattle.unit('target').flags.downed).toBe(true);
    expect(playerBattle.unit('target').flags.dead).toBe(false);
  });
});
