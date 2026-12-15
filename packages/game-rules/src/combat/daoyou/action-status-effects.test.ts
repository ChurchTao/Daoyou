import { barriersOf, placeBarrierInstance, statusesOf } from '@daoyou/combat-core/units';
import { describe, expect, it } from 'vitest';
import { createDaoyouRuleset } from './index.js';
import { COMBAT_V6_CHARACTER_BUILD_VERSIONS as versions } from '@daoyou/game-domain/combat';
import { createBattle } from '@daoyou/combat-core/session';
import { type Command, type SkillDef, type StatusDef } from '@daoyou/combat-core/types';
const attack: SkillDef = {
  id: 'strike',
  name: '打击',
  tags: ['spell'],
  targeting: { side: 'enemy' },
  effects: [{ type: 'strike', kind: 'spell', coeff: 1, power: 0 }],
};
function setup(
  skills: SkillDef[] = [attack],
  statuses: StatusDef[] = [],
  hit = 1,
) {
  return createBattle({
    seed: 1,
    versions,
    skills,
    statusDefs: statuses,
    ruleset: createDaoyouRuleset({
      formulas: {
        baseDamage: () => 100,
        normalAttackHitChance: () => hit,
        fluctuationMin: 1,
        fluctuationMax: 1,
        physicalFluctuationMin: 1,
        physicalFluctuationMax: 1,
      },
    }),
    units: [
      {
        id: 's',
        name: '施法者',
        kind: 'player',
        side: 0,
        attrs: { hp: 10000, maxHp: 10000, speed: 100 },
        skills: skills.map((s) => s.id),
      },
      {
        id: 't',
        name: '目标',
        kind: 'player',
        side: 1,
        attrs: { hp: 10000, maxHp: 10000, speed: 1 },
      },
    ],
  });
}
type B = ReturnType<typeof setup>;
function round(
  b: B,
  command: Command = { type: 'skill', skillId: 'strike', targets: ['t'] },
) {
  b.submit('s', command);
  b.submit('t', { type: 'defend' });
  b.lockAndResolve();
}
function shield(b: B, amount: number, id = 'shield') {
  placeBarrierInstance(b.unit('t'), {
    id,
    kind: id,
    name: id,
    current: amount,
    sourceId: 't',
    appliedRound: 0,
    remainingRounds: 5,
  });
}
const weak: StatusDef = {
  id: 'weak',
  name: '弱化下次出手',
  kind: 'weak',
  consumeAfterDamagingAction: true,
  damageDealtPhysical: 0.5,
  damageDealtSpell: 0.5,
};
describe('护盾额外损伤', () => {
  it('多个护盾只消耗等价伤害预算，默认行为保持不变', () => {
    for (const factor of [0, 1]) {
      const b = setup([
        { ...attack, modifiers: [{ barrierDamageBonus: factor }] },
      ]);
      shield(b, 60, 'a');
      shield(b, 60, 'b');
      round(b);
      expect(b.unit('t').attrs.hp).toBe(factor ? 9960 : 10000);
      expect(barriersOf(b.unit('t')).reduce((n, x) => n + x.current, 0)).toBe(
        factor ? 0 : 20,
      );
    }
  });
});
describe('下一次伤害行动状态', () => {
  it('整次多段攻击都受削弱，随后消耗；辅助行动不消耗', () => {
    const b = setup(
      [{ ...attack, effects: [attack.effects[0], attack.effects[0]] }],
      [weak],
    );
    b.applyStatus('s', 'weak', 5);
    round(b, { type: 'defend' });
    expect(statusesOf(b.unit('s')).some((s) => s.id === 'weak')).toBe(true);
    round(b);
    expect(b.unit('t').attrs.hp).toBe(9900);
    expect(statusesOf(b.unit('s'))).toEqual([]);
    round(b);
    expect(b.unit('t').attrs.hp).toBe(9700);
  });
  it('普攻落空时保留弱化，技能伤害被护盾完全吸收时消耗弱化', () => {
    const miss = setup([attack], [weak], 0);
    miss.applyStatus('s', 'weak', 5);
    round(miss, { type: 'attack', target: 't' });
    expect(statusesOf(miss.unit('s')).some((s) => s.id === 'weak')).toBe(true);
    const blocked = setup([attack], [weak]);
    blocked.applyStatus('s', 'weak', 5);
    shield(blocked, 1000);
    round(blocked);
    expect(blocked.unit('t').attrs.hp).toBe(10000);
    expect(statusesOf(blocked.unit('s'))).toEqual([]);
  });
});
