import { describe, expect, it } from 'vitest';
import { DamageOrigin, EffectType, HookName, SkillTag, TargetSide } from '@daoyou/combat-core/enums';
import { createBattle } from '@daoyou/combat-core/session';
import { type SkillDef, type StatusDef } from '@daoyou/combat-core/types';
import { combatV6Units } from '../combat/presentation.js';
import { projectReplayUnits } from '../combat/arena.js';
import { createDaoyouRuleset } from '../combat/daoyou/index.js';
import { COMBAT_V6_BASE_PROJECTION_VERSIONS } from '@daoyou/game-domain/combat';
import { CHARACTER_MANUALS_V1, MANUAL_PACK } from '@daoyou/game-content/manuals';
import { compileManualCombat } from '@daoyou/game-content/manuals/combat';
import { manualMechanismValue } from './mechanism-value.js';
import { loadManualPack } from '@daoyou/game-domain/manuals/authoring';

const statuses: StatusDef[] = [
  { id: 'dot', name: '毒', kind: 'dot', category: 'dot' },
  { id: 'debuff', name: '减益', kind: 'debuff', category: 'debuff' },
  {
    id: 'control',
    name: '封法',
    kind: 'control',
    category: 'control',
    sealScope: 'skills',
  },
  {
    id: 'revive',
    name: '锢魂',
    kind: 'revive',
    category: 'control',
    blocksRevive: true,
  },
  {
    id: 'locked',
    name: '不可驱散',
    kind: 'locked',
    category: 'control',
    dispellable: false,
  },
];
const attack: SkillDef = {
  id: 'strike',
  name: '打击',
  tags: [SkillTag.Physical],
  targeting: { side: TargetSide.Enemy },
  effects: [{ type: EffectType.Strike, kind: 'physical' }],
};
function setup(ids: string[], level = 9, skill = attack) {
  const passives = ids.flatMap(id => {
    const manual = CHARACTER_MANUALS_V1.find(m => m.id === `character_manual.${id}`)!;
    return compileManualCombat(manual, manualMechanismValue(manual.mechanism, level)).skills;
  });
  const session = createBattle({
    seed: 42,
    versions: COMBAT_V6_BASE_PROJECTION_VERSIONS,
    ruleset: createDaoyouRuleset({
      formulas: {
        baseDamage: () => 1000,
        normalAttackHitChance: () => 1,
        fluctuationMin: 1,
        fluctuationMax: 1,
        defendPhysicalFactor: 1,
      },
    }),
    skills: [skill, ...passives],
    statusDefs: statuses,
    units: [
      {
        id: 'a',
        name: 'a',
        side: 0,
        kind: 'player',
        skills: [skill.id],
        passives: passives.map((s) => s.id),
        skillLevels: Object.fromEntries(passives.map(s => [s.id, level])),
        attrs: {
          hp: 10000,
          maxHp: 10000,
          mp: 1000,
          maxMp: 1000,
          speed: 20,
          physicalAtk: 100,
          physicalDef: 0,
          critRate: 0,
          spellCritRate: 0,
        },
      },
      {
        id: 'b',
        name: 'b',
        side: 1,
        kind: 'npc',
        skills: [skill.id],
        attrs: {
          hp: 10000,
          maxHp: 10000,
          speed: 10,
          physicalAtk: 1,
          physicalDef: 0,
          critRate: 0,
        },
      },
    ],
  });
  return session;
}
function strike(
  session: ReturnType<typeof setup>,
  kind: 'physical' | 'spell' | 'fixed',
  defense = false,
  extra = {},
) {
  return session.hooks.emit(HookName.OnHitCalc, {
    source: session.unit(defense ? 'b' : 'a'),
    target: session.unit(defense ? 'a' : 'b'),
    kind,
    damage: 1000,
    origin: DamageOrigin.ActionDirect,
    skillId: attack.id,
    isPrimary: true,
    ...extra,
  }).damage!;
}

describe('首版功法内容合同', () => {
  it('拒绝不成长的机制与回合恢复的目标条件', () => {
    const data = structuredClone(MANUAL_PACK);
    data.manuals[0].mechanism.valueAt9 = data.manuals[0].mechanism.valueAt1;
    expect(() => loadManualPack(data)).toThrow();
    data.manuals[0].mechanism.valueAt9 = 0.01;
    data.manuals[0].mechanism.condition = 'targetHpBelow50';
    expect(() => loadManualPack(data)).toThrow();
  });
});

describe('单条件机制结算', () => {
  it.each([
    { kind: 'physical', type: '物理', level: 1, rate: '6%' },
    { kind: 'spell', type: '法术', level: 9, rate: '16%' },
  ] as const)('惊蛰十二变显示本轮$type减伤，旁观者看不到私有功法', ({ kind, type, level, rate }) => {
    const battle = setup(['jingzhe'], level, { ...attack, tags: [kind], effects: [{ type: 'strike', kind }] });
    const view = () => combatV6Units(battle.snapshot(), statuses);
    battle.submit('a', { type: 'defend' });
    battle.submit('b', { type: 'skill', skillId: attack.id, targets: ['a'] });
    battle.lockAndResolve();
    const shown = projectReplayUnits(view(), 'a', 0)[0]!.statuses.find(s => s.name === '惊蛰十二变');
    expect(shown?.description).toContain(type);
    expect(shown?.description).toContain(rate);
    expect(shown?.remainingRounds).toBe(1);
    expect(projectReplayUnits(view(), 'b', 1)[0]!.statuses.some(s => s.name === '惊蛰十二变')).toBe(false);
    battle.submit('a', { type: 'defend' });
    battle.submit('b', { type: 'defend' });
    battle.lockAndResolve();
    expect(view()[0]!.statuses.some(s => s.name === '惊蛰十二变')).toBe(false);
  });

  it('直接攻击增益按照主目标和伤害类型生效', () => {
    for (const [id, damage] of [
      ['gengjin', 1030],
      ['qingyuan', 1040],
    ] as const) {
      const s = setup([id]);
      expect(strike(s, 'physical')).toBeCloseTo(damage);
      expect(strike(s, 'physical', false, { isPrimary: false })).toBe(1000);
      expect(
        strike(s, 'physical', false, { origin: DamageOrigin.HookDerived }),
      ).toBe(1000);
      expect(strike(s, 'physical', false, { percentageDamage: true })).toBe(
        1000,
      );
      const art = setup([id], 9, {
        ...attack,
        tags: [SkillTag.Physical, SkillTag.Art],
      });
      expect(strike(art, 'physical')).toBe(1000);
    }
  });
  it('治疗/护盾只增强低血主目标，不增强派生恢复', () => {
    const s = setup(['qingmu', 'yudan', 'tianluo']);
    s.unit('b').attrs.hp = 4999;
    const base = {
      source: s.unit('a'),
      target: s.unit('b'),
      skillId: attack.id,
      isPrimary: true,
      origin: DamageOrigin.ActionDirect,
    };
    expect(
      s.hooks.emit(HookName.OnHealCalc, { ...base, heal: 1000 }).heal,
    ).toBeCloseTo(1220.8);
    expect(
      s.hooks.emit(HookName.OnBarrierCalc, { ...base, barrier: 1000 }).barrier,
    ).toBeCloseTo(1150);
    expect(
      s.hooks.emit(HookName.OnHealCalc, {
        ...base,
        heal: 1000,
        isPrimary: false,
      }).heal,
    ).toBe(1000);
    expect(
      s.hooks.emit(HookName.OnHealCalc, {
        ...base,
        heal: 1000,
        origin: DamageOrigin.HookDerived,
      }).heal,
    ).toBe(1000);
  });
  it('回合恢复受半血/半蓝、伤势和存活限制，且向下取整', () => {
    const s = setup(['changchun', 'qingquan', 'qingmu', 'yudan']);
    s.unit('a').attrs.hp = 4990;
    s.unit('a').attrs.mp = 490;
    s.hooks.emit(HookName.OnRoundEnd);
    expect(s.unit('a').attrs.hp).toBe(5065);
    expect(s.unit('a').attrs.mp).toBe(497);
    s.unit('a').wound = 5100;
    s.unit('a').attrs.hp = 4800;
    s.hooks.emit(HookName.OnRoundEnd);
    s.hooks.emit(HookName.OnRoundEnd);
    expect(s.unit('a').attrs.hp).toBe(4900);
    s.unit('a').flags.downed = true;
    s.unit('a').attrs.hp = 0;
    s.hooks.emit(HookName.OnRoundEnd);
    expect(s.unit('a').attrs.hp).toBe(0);
  });
});
