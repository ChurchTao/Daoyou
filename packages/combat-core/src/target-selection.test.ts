import { readMemory } from './memory.js';
import { appendStatusInstance, barriersOf, placeBarrierInstance, removeBarrierInstances, statusesOf } from './effect-instances.js';
import { describe, expect, it } from 'vitest';
import { createBattle } from './session.js';
import type { LineupUnit, Ruleset, SkillDef } from './types.js';

const rules: Ruleset = {
  name: 'target-selection', maxRounds: 10,
  formulas: {
    fluctuationMin: 1, fluctuationMax: 1, physicalFluctuationMin: 1, physicalFluctuationMax: 1,
    critMultiplier: 2, furyAtkMultiplier: 1, defendPhysicalFactor: 1,
    physicalBase: () => 1, spellBase: () => 10, baseDamage: () => 10,
    physicalHitChance: () => 1, sealHitChance: () => 1, fleeChance: () => 0,
  },
  hpZeroOutcome: () => 'dead', decideCommand: () => ({ type: 'defend' }),
};
const versions = { engineVersion: 'combat-v6', rulesetVersion: 'test', contentVersion: 'test', projectionVersion: 'test' };
const strike: SkillDef = {
  id: 'strike', name: 'strike', tags: ['spell'], costMp: 'targets * 30',
  targeting: { side: 'enemy', mode: 'fill', count: 2, maxSelected: 1 },
  effects: [{ type: 'strike', kind: 'spell', coeff: 1 }],
};
function fixture(skill = strike, mp = 150, enemies: Partial<LineupUnit>[] = []) {
  const b = createBattle({ seed: 1, versions, ruleset: rules, skills: [skill], units: [
    { id: 'source', name: 'source', kind: 'player', side: 0, skills: [skill.id], attrs: { hp: 100, maxHp: 100, mp, maxMp: mp, speed: 2000 } },
    ...Array.from({ length: 5 }, (_, i): LineupUnit => ({ id: `enemy${i}`, name: `enemy${i}`, kind: 'npc', side: 1, attrs: { hp: 1000, speed: 10 + i }, ...enemies[i] })),
  ] });
  function mark(index: number, owner = 'source') {
    appendStatusInstance(b.state.units[index + 1], { id: 'marker', kind: 'marker', sourceId: owner, stacks: 1, remainingRounds: 3, appliedRound: 1, speedMod: 0, attrMods: {}, damageTakenPhysical: 1, damageTakenSpell: 1, healTaken: 1, healDealt: 1 });
  }
  function cast(primary = 'enemy0') {
    b.submit('source', { type: 'skill', skillId: skill.id, targets: [primary] });
    b.lockAndResolve();
    return b.state.units.filter(u => u.side === 1 && u.attrs.hp < 1000).map(u => u.id);
  }
  return { b, mark, cast };
}

describe('source-bound secondary target selection', () => {
  it('never borrows another source mark or strikes the marked primary twice', () => {
    const marked = { ...strike, targeting: { ...strike.targeting, rankBy: 'ownedTargetStatus.marker' } };
    const other = fixture(marked);
    other.mark(4, 'someone-else');
    expect(other.cast()).toEqual(['enemy0', 'enemy1']);
    const primary = fixture(marked);
    primary.mark(0);
    expect(primary.cast()).toEqual(['enemy0', 'enemy1']);
    const secondary = fixture(marked);
    secondary.mark(4);
    expect(secondary.cast()).toEqual(['enemy0', 'enemy4']);
  });

  it('fills by configured passive priority before effective speed without replacing the primary', () => {
    const { cast } = fixture({ ...strike, targeting: { ...strike.targeting, count: 3, rankBy: '2 * targetKnown.advanced + targetKnown.normal + targetEffective.speed / (1 + targetEffective.speed)' } }, 150, [
      {}, { attrs: { hp: 1000, speed: 1000 } }, { passives: ['normal'] }, { passives: ['advanced'] }, {},
    ]);
    expect(cast()).toEqual(['enemy0', 'enemy2', 'enemy3']);
  });
});

it('复活前可预选自己和倒地队友，当前目标与费用仍按实际站位计算', () => {
  const aid: SkillDef = {
    id: 'aid', name: '援护', tags: [], targeting: { side: 'ally', count: 2 },
    costMp: 'targets * 5', effects: [],
  };
  const self: SkillDef = { ...aid, id: 'self', targeting: { side: 'self' } };
  const battle = createBattle({ seed: 1, versions, ruleset: { ...rules, deferredPlayerCommands: true }, skills: [aid, self], units: [
    { id: 'source', name: '施术者', kind: 'player', side: 0, slot: 0, skills: [aid.id, self.id], attrs: { hp: 100, mp: 50 } },
    { id: 'ally', name: '队友', kind: 'player', side: 0, slot: 1, attrs: { hp: 100 } },
    { id: 'pet', name: '灵兽', kind: 'pet', ownerId: 'source', side: 0, slot: 2, attrs: { hp: 100 } },
    { id: 'enemy', name: '敌人', kind: 'npc', side: 1, attrs: { hp: 100 } },
  ] });
  for (const id of ['source', 'pet']) {
    battle.unit(id).flags.downed = true;
    battle.unit(id).attrs.hp = 0;
  }
  const before = battle.snapshot();
  const [preAid, preSelf] = battle.queryCommands('source', 'preselect').skills;
  const [nowAid, nowSelf] = battle.queryCommands('source', 'current').skills;
  expect(preAid).toMatchObject({ selectableTargetIds: ['source', 'ally'], costs: { mp: 10 } });
  expect(nowAid).toMatchObject({ selectableTargetIds: ['ally'], costs: { mp: 5 } });
  expect(preSelf).toMatchObject({ selectableTargetIds: ['source'], canPreselect: true });
  expect(nowSelf).toMatchObject({ selectableTargetIds: [], canExecuteNow: false, canPreselect: true });
  expect(battle.snapshot()).toEqual(before);
});

describe('attached recovery targeting', () => {
  const recover: SkillDef = {
    id: 'recover', name: 'recover', tags: ['spell'], targeting: { side: 'enemy', count: 1 },
    effects: [{ type: 'randomBranch', branchId: 'recovery-share', chance: 'injuredAllyCount==1',
      successEffects: [{ type: 'heal', power: 100, includeHealPower: false, targeting: { side: 'ally', mode: 'lowestHp', count: 1, preferInjured: true } }],
      failureEffects: [{ type: 'heal', power: 70, includeHealPower: false, targeting: { side: 'ally', mode: 'lowestHp', count: 2, preferInjured: true } }],
    }],
  };
  function healingBattle(allies: LineupUnit[], skill = recover) {
    const reject: SkillDef = { id: 'reject', name: 'reject', tags: ['passive'], targeting: { side: 'self' }, effects: [], innate: { rejectHpRecovery: true } };
    return createBattle({ seed: 1, versions, ruleset: rules, skills: [skill, reject], units: [
      { id: 'source', name: 'source', kind: 'player', side: 0, skills: [skill.id], attrs: { hp: 100, maxHp: 100, speed: 2000 } },
      ...allies,
      { id: 'enemy', name: 'enemy', kind: 'npc', side: 1, attrs: { hp: 1000 } },
    ] });
  }
  function cast(battle: ReturnType<typeof healingBattle>) {
    battle.submit('source', { type: 'skill', skillId: recover.id, targets: ['enemy'] });
    battle.lockAndResolve();
  }
  it('gives the single recoverable injured ally the full heal despite a lower rejected HP bar', () => {
    const battle = healingBattle([
      { id: 'blocked', name: 'blocked', kind: 'pet', side: 0, passives: ['reject'], attrs: { hp: 1, maxHp: 1000 } },
      { id: 'ally', name: 'ally', kind: 'player', side: 0, attrs: { hp: 200, maxHp: 1000 } },
    ]);
    cast(battle);
    expect(battle.unit('ally').attrs.hp).toBe(300);
    expect(battle.unit('blocked').attrs.hp).toBe(1);
  });
  it('locks the split before the first recipient fills up', () => {
    const battle = healingBattle([
      { id: 'small', name: 'small', kind: 'pet', side: 0, attrs: { hp: 1, maxHp: 10 } },
      { id: 'ally', name: 'ally', kind: 'player', side: 0, attrs: { hp: 200, maxHp: 1000 } },
    ]);
    cast(battle);
    expect(battle.unit('small').attrs.hp).toBe(10);
    expect(battle.unit('ally').attrs.hp).toBe(270);
  });
  it('settles declared facts and healing after the last enemy dies without adding a new status', () => {
    const skill: SkillDef = {
      id: 'terminal-recovery', name: 'terminal-recovery', tags: ['spell'], targeting: { side: 'enemy' },
      effects: [
        { type: 'strike', kind: 'fixed', power: 10 },
        { type: 'modifyFact', key: 'injured_snapshot', value: 'injuredAllyCount' },
        { type: 'heal', power: 60, includeHealPower: false, targeting: { side: 'self' }, when: { expression: 'fact.injured_snapshot==1' } },
        { type: 'applyStatus', statusId: 'regrowth', duration: 2, targeting: { side: 'self' } },
      ],
    };
    const battle = createBattle({ seed: 1, versions, ruleset: rules, skills: [skill],
      statusDefs: [{ id: 'regrowth', name: 'regrowth', kind: 'regrowth', periodicHeal: { power: 50 } }],
      units: [
        { id: 'source', name: 'source', kind: 'player', side: 0, skills: [skill.id], attrs: { hp: 30, maxHp: 100, speed: 2000 } },
        { id: 'enemy', name: 'enemy', kind: 'npc', side: 1, attrs: { hp: 1, maxHp: 1 } },
      ],
    });
    battle.submit('source', { type: 'skill', skillId: skill.id, targets: ['enemy'] });
    battle.lockAndResolve();
    expect(battle.finished).toBe(true);
    expect(readMemory(battle.unit('source'), 'injured_snapshot')).toBe(1);
    expect(battle.unit('source').attrs.hp).toBe(90);
    expect(statusesOf(battle.unit('source'))).toEqual([]);
  });
});

describe('frozen action target expressions', () => {
  it('keeps original target indexes in effects, conditions and modifiers after the primary dies', () => {
    const skill: SkillDef = {
      id: 'indexed', name: 'indexed', tags: ['spell'], targeting: { side: 'enemy', mode: 'fill', count: 2 },
      modifiers: [{ damageBonus: 'actionTargetCount*0.1', when: { expression: 'actionTargetIndex==1' } }],
      effects: [
        { type: 'strike', kind: 'fixed', power: 1 },
        { type: 'strike', kind: 'fixed', power: 'actionTargetCount+actionTargetIndex*10', when: { expression: 'actionTargetIndex>0' } },
        { type: 'strike', kind: 'spell', coeff: 1 },
        { type: 'applyBarrier', id: 'self', kind: 'self', name: 'self', power: 'actionTargetCount', duration: 2,
          targeting: { side: 'self' }, when: { expression: 'actionTargetIndex==-1' } },
      ],
    };
    const b = createBattle({ seed: 1, versions, skills: [skill],
      ruleset: { ...rules, formulas: { ...rules.formulas, baseDamage: input => input.kind === 'fixed' ? input.power : 10 } },
      units: [
        { id: 'source', name: 'source', kind: 'player', side: 0, skills: [skill.id], attrs: { hp: 100, speed: 2000 } },
        { id: 'enemy0', name: 'enemy0', kind: 'npc', side: 1, attrs: { hp: 1, maxHp: 1 } },
        { id: 'enemy1', name: 'enemy1', kind: 'npc', side: 1, attrs: { hp: 1000 } },
      ],
    });
    b.submit('source', { type: 'skill', skillId: skill.id, targets: ['enemy0'] });
    b.lockAndResolve();
    expect(b.unit('enemy0').flags.dead).toBe(true);
    expect(barriersOf(b.unit('source'))[0].current).toBe(2);
    const hits = b.log().filter(event => event.type === 'damage' && event.targetId === 'enemy1');
    expect(hits.map(event => event.type === 'damage' ? event.amount : 0)).toEqual([1, 14, 12]);
  });
});

describe('command target and payment quotation', () => {
  it('quotes all eligible recipients for an unrestricted all-target cast', () => {
    const { b, cast } = fixture({ ...strike, targeting: { side: 'enemy', mode: 'all' } });
    expect(b.queryCommands('source').skills[0].costs.mp).toBe(150);
    expect(cast()).toHaveLength(5);
    expect(b.unit('source').attrs.mp).toBe(0);
  });

  it('quotes only seats the fill policy can actually use', () => {
    const skill: SkillDef = { ...strike, targeting: { ...strike.targeting, count: 3, excludeFillStatusKinds: ['marker'] } };
    const { b, mark, cast } = fixture(skill, 60);
    for (const enemy of [2, 3, 4]) mark(enemy);
    const before = b.snapshot();
    expect(b.queryCommands('source').skills[0]).toMatchObject({ costs: { mp: 60 }, canExecuteNow: true });
    expect(b.snapshot()).toEqual(before);
    expect(cast()).toEqual(['enemy0', 'enemy1']);
    expect(b.unit('source').attrs.mp).toBe(0);
  });
});

describe('locked barrier payment', () => {
  const skill = { ...strike, costHp: 20, barrierAlternativeCost: 'ward' };
  const ward = { id: 'ward', kind: 'ward', name: 'Ward', instance: 2,
    sourceId: 'source', current: 10, remainingRounds: 3, appliedRound: 1 };
  const command = { type: 'skill', skillId: skill.id, targets: ['enemy0'] } as const;

  it('consumes the locked instance even when an older shield has the same id', () => {
    const { b } = fixture(skill);
    const source = b.unit('source');
    const older = { ...ward, kind: 'older-ward', instance: 1, current: 0 };
    const locked = { ...ward };
    placeBarrierInstance(source, older);
    placeBarrierInstance(source, locked);
    expect(b.queryCommands(source.id).skills[0].costs.barrier).toEqual({ id: 'ward', name: 'Ward' });
    b.submit(source.id, { ...command, targets: [...command.targets] });
    older.current = 10;
    b.lockAndResolve();
    expect(barriersOf(source)).toEqual([older]);
    expect(source.attrs.hp).toBe(100);
    expect(source.attrs.mp).toBe(90);
  });

  it('rejects a replacement with the same id without charging HP or MP', () => {
    const { b } = fixture(skill);
    const source = b.unit('source');
    placeBarrierInstance(source, ward);
    b.submit(source.id, { ...command, targets: [...command.targets] });
    removeBarrierInstances(source, [ward]);
    const replacement = { ...ward, instance: 3 };
    placeBarrierInstance(source, replacement);
    b.lockAndResolve();
    expect(b.log()).toContainEqual(expect.objectContaining({ type: 'actionFailed', reason: 'barrier-cost-lost' }));
    expect(barriersOf(source)).toEqual([replacement]);
    expect(source.attrs.hp).toBe(100);
    expect(source.attrs.mp).toBe(150);
  });
});

describe('probabilistic target-count cost preflight', () => {
  const area: SkillDef = { ...strike, targeting: { ...strike.targeting, count: 3, extraChance: 1, extraCount: 2, extraWhenAffordable: true } };

  it('quotes the optional cost without consuming RNG and skips a bonus the unit cannot afford', () => {
    const { b, cast } = fixture(area, 149);
    const before = b.state.rngState;
    const option = b.queryCommands('source').skills[0];
    expect(option.costs).toMatchObject({ mp: 90, mpRange: [90, 150] });
    expect(option.executionReasons).not.toContain('insufficient-mp');
    expect(b.state.rngState).toBe(before);
    expect(cast()).toHaveLength(3);
    expect(b.state.units[0].attrs.mp).toBe(59);
  });

  it('includes and pays the extra targets at the exact cost', () => {
    const { b, cast } = fixture(area);
    expect(cast()).toHaveLength(5);
    expect(b.state.units[0].attrs.mp).toBe(0);
  });
});
