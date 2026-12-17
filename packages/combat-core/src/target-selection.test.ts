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
    baseDamage: () => 10,
    normalAttackHitChance: () => 1, sealHitChance: () => 1, fleeChance: () => 0,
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

describe('command targets at the start of an action', () => {
  const single: SkillDef = { ...strike, targeting: { side: 'enemy' }, failWithoutFallback: true };
  const revive: SkillDef = { id: 'revive', name: 'revive', tags: ['spell'],
    targeting: { side: 'ally', includeDowned: true, onlyDowned: true }, effects: [{ type: 'revive', hpRatio: 0.5 }] };
  const hide: SkillDef = { id: 'hide', name: 'hide', tags: ['spell'], targeting: { side: 'self' },
    effects: [{ type: 'applyStatus', statusId: 'hidden', duration: 2 }] };

  function battle(skill: SkillDef, outcome: 'dead' | 'downed' = 'dead') {
    const b = createBattle({ seed: 1, versions, ruleset: { ...rules, hpZeroOutcome: () => outcome },
      skills: [skill, revive, hide, { id: 'immune', name: 'immune', tags: ['passive'], targeting: { side: 'self' },
        effects: [], innate: { immuneStatusKinds: ['hidden'] } }, { id: 'reveal', name: 'reveal', tags: ['passive'], targeting: { side: 'self' },
        effects: [], innate: { revealStealth: true } }],
      statusDefs: [{ id: 'hidden', name: 'hidden', kind: 'hidden', untargetable: true },
        { id: 'splash', name: 'splash', kind: 'splash', modifiers: [{ splash: { factor: 0.5, count: 2 } }] }],
      units: [
        { id: 'fast', name: 'fast', kind: 'player', side: 0, attrs: { hp: 100, speed: 500 } },
        { id: 'slow', name: 'slow', kind: 'player', side: 0, skills: [skill.id], attrs: { hp: 100, mp: 100, maxMp: 100, speed: 100 } },
        { id: 'a', name: 'a', kind: 'player', side: 1, slot: 2, skills: [hide.id], attrs: { hp: 1, maxHp: 100, speed: 400 } },
        { id: 'c', name: 'c', kind: 'player', side: 1, slot: 1, skills: [revive.id], attrs: { hp: 100, speed: 200 } },
        { id: 'b', name: 'b', kind: 'player', side: 1, slot: 0, attrs: { hp: 100, speed: 10 } },
      ] });
    b.submit('slow', { type: 'skill', skillId: skill.id, targets: [skill.targeting.side === 'ally' ? 'fast' : 'a'] });
    return b;
  }

  it('群体受术冷却只记录成功目标，独立于施法冷却，免疫者仍可选', () => {
    const group: SkillDef = { ...hide, id: 'group', cooldownRounds: 2, targetCooldownRounds: 4,
      targeting: { side: 'enemy', mode: 'all' } };
    const b = battle(group);
    b.unit('c').passives.push('immune');
    b.lockAndResolve();
    expect(b.unit('slow').cooldowns?.group).toBe(3);
    expect(b.unit('c').targetCooldowns).toBeUndefined();
    const option = () => b.queryCommands('slow', 'preselect').skills[0];
    expect(option()).toMatchObject({ cooldownRemaining: 1, selectableTargetIds: ['c'], targetCooldownRemaining: { a: 3, b: 3 } });
    b.lockAndResolve();
    expect(option().canPreselect).toBe(true);
    expect(option().selectableTargetIds).toEqual(['c']);
    b.lockAndResolve();
    b.lockAndResolve();
    expect(option().targetCooldownRemaining).toBeUndefined();
    expect(option().selectableTargetIds).toHaveLength(3);
  });

  it('受术间隔随绝对回合推进，倒地复活不重置', () => {
    const mark: SkillDef = { ...single, targetCooldownRounds: 4 };
    const b = battle(mark, 'downed');
    b.lockAndResolve();
    expect(b.unit('a').flags.downed).toBe(true);
    expect(b.unit('a').targetCooldowns?.strike).toBe(5);
    b.submit('c', { type: 'skill', skillId: revive.id, targets: ['a'] });
    b.lockAndResolve();
    expect(b.unit('a').flags.downed).toBeFalsy();
    expect(b.queryCommands('slow').skills[0].targetCooldownRemaining).toEqual({ a: 2 });
  });

  it.each(['attack', 'skill'] as const)('uses the same visible slot order for %s after a kill', type => {
    const b = battle(single);
    if (type === 'attack') b.submit('slow', { type, target: 'a' });
    b.submit('fast', { type: 'attack', target: 'a' });
    b.lockAndResolve();
    expect(b.log().filter(event => event.type === 'retarget')).toEqual([
      { type: 'retarget', unitId: 'slow', from: 'a', to: 'b' },
    ]);
    expect(b.unit('b').attrs.hp).toBe(90);
    expect(b.unit('c').attrs.hp).toBe(100);
  });

  it('excludes a captured unit from both command previews and attack resolution', () => {
    const { b } = fixture(single);
    b.submit('source', { type: 'attack', target: 'enemy0' });
    b.unit('enemy0').flags.capturedBy = 'source';
    const options = b.queryCommands('source');
    expect(options.attackTargetIds).toEqual(['enemy1', 'enemy2', 'enemy3', 'enemy4']);
    expect(options.skills[0].selectableTargetIds).toEqual(options.attackTargetIds);
    b.lockAndResolve();
    expect(b.unit('enemy0').attrs.hp).toBe(1000);
    expect(b.unit('enemy1').attrs.hp).toBe(990);
  });

  it('keeps strict fill eligibility when a visible primary acquires an excluded status', () => {
    const { b, mark } = fixture({ ...strike, failWithoutFallback: true,
      targeting: { ...strike.targeting, excludeStatusKinds: ['marker'], requireSelectedPrimary: true } });
    b.submit('source', { type: 'skill', skillId: strike.id, targets: ['enemy1'] });
    mark(1);
    b.lockAndResolve();
    expect(b.log()).toContainEqual(expect.objectContaining({ type: 'actionFailed', reason: 'no-target' }));
    expect(b.unit('source').attrs.mp).toBe(150);
    expect(b.log().some(event => event.type === 'retarget')).toBe(false);
  });

  it('chooses the replacement by slot before ranking secondary targets', () => {
    const { b } = fixture({ ...strike, targeting: { ...strike.targeting, fillPriority: 'speed' } });
    b.submit('source', { type: 'skill', skillId: strike.id, targets: ['enemy1'] });
    b.unit('enemy1').flags.dead = true;
    b.lockAndResolve();
    expect(b.log()).toContainEqual(expect.objectContaining({ type: 'actionStart', unitId: 'source',
      command: { type: 'skill', skillId: strike.id, targets: ['enemy0', 'enemy4'] } }));
  });

  it.each(['dead', 'downed'] as const)('keeps the skill and redirects attached effects when the primary is %s', outcome => {
    const b = battle({ ...single, effects: [...strike.effects,
      { type: 'strike', kind: 'spell', coeff: 1, targeting: { side: 'enemy', requireSelectedPrimary: true } }] }, outcome);
    b.submit('fast', { type: 'attack', target: 'a' });
    b.lockAndResolve();
    expect(b.log().filter(e => e.type === 'retarget')).toEqual([{ type: 'retarget', unitId: 'slow', from: 'a', to: 'b' }]);
    expect(b.unit('b').attrs.hp).toBe(80);
    expect(b.unit('slow').attrs.mp).toBe(70);
    expect(b.unit('slow').actionHistory?.lastAttackTargetId).toBe('b');
  });

  it('retains the original primary if revived before the caster acts', () => {
    const b = battle(single, 'downed');
    b.submit('fast', { type: 'attack', target: 'a' });
    b.submit('c', { type: 'skill', skillId: revive.id, targets: ['a'] });
    b.lockAndResolve();
    expect(b.log().some(e => e.type === 'unitRevived')).toBe(true);
    expect(b.log().some(e => e.type === 'retarget')).toBe(false);
    expect(b.unit('a').attrs.hp).toBe(40);
  });

  it.each(['attack', 'skill'] as const)('隐身不影响 %s 预选，出手时无看破才转火', type => {
    const b = battle(single);
    b.applyStatus('a', 'hidden', 3);
    const pre = b.queryCommands('slow', 'preselect');
    expect(pre.attackTargetIds).toContain('a');
    expect(pre.skills[0].selectableTargetIds).toContain('a');
    expect(b.queryCommands('slow', 'current').attackTargetIds).not.toContain('a');
    b.submit('slow', type === 'attack' ? { type, target: 'a' } : { type, skillId: single.id, targets: ['a'] });
    b.lockAndResolve();
    expect(b.log()).toContainEqual({ type: 'retarget', unitId: 'slow', from: 'a', to: 'b' });
    expect(b.unit('a').attrs.hp).toBe(1);
    expect(b.unit('b').attrs.hp).toBe(90);
  });

  it('全员隐身时仍可预选，出手无替代目标不扣费也不命中', () => {
    const b = battle(single);
    for (const id of ['a', 'b', 'c']) b.applyStatus(id, 'hidden', 3);
    expect(b.queryCommands('slow', 'preselect').skills[0]).toMatchObject({ canPreselect: true, canExecuteNow: false });
    b.lockAndResolve();
    expect(b.unit('slow').attrs.mp).toBe(100);
    expect(b.log()).toContainEqual(expect.objectContaining({ type: 'actionFailed', unitId: 'slow', reason: 'no-target' }));
  });

  it('隐身伤员可预选，治疗只补到出手时可命中的伤员', () => {
    const b = battle({ ...single, targeting: { side: 'ally', recoveryTarget: 'injured', preferInjured: true },
      effects: [{ type: 'heal', power: 10 }] });
    for (const id of ['slow', 'fast']) Object.assign(b.unit(id).attrs, { hp: 50, maxHp: 100 });
    b.applyStatus('fast', 'hidden', 3);
    expect(b.queryCommands('slow', 'preselect').skills[0].selectableTargetIds).toContain('fast');
    b.lockAndResolve();
    expect(b.unit('fast').attrs.hp).toBe(50);
    expect(b.unit('slow').attrs.hp).toBe(60);
  });

  it('replaces a hidden required primary before filling and charging the group once', () => {
    const b = battle({ ...strike, targeting: { ...strike.targeting, requireSelectedPrimary: true } });
    b.submit('a', { type: 'skill', skillId: hide.id, targets: [] });
    b.lockAndResolve();
    expect(b.log()).toContainEqual(expect.objectContaining({ type: 'actionStart', unitId: 'slow',
      command: { type: 'skill', skillId: strike.id, targets: ['b', 'c'] } }));
    expect(b.unit('slow').attrs.mp).toBe(40);
    expect(b.unit('a').attrs.hp).toBe(1);
  });

  it.each(['escaped', 'benched'] as const)('replaces an %s target without changing the submitted command', flag => {
    const { b } = fixture(single);
    const command = { type: 'skill' as const, skillId: single.id, targets: ['enemy2'] };
    b.submit('source', command);
    b.unit('enemy2').flags[flag] = true;
    b.lockAndResolve();
    expect(command.targets).toEqual(['enemy2']);
    expect(b.unit('enemy0').attrs.hp).toBe(990);
  });

  it('promotes a surviving selected target and replaces only the lost seat', () => {
    const { b } = fixture({ ...single, targeting: { side: 'enemy', count: 3, maxSelected: 3 } });
    b.submit('source', { type: 'skill', skillId: single.id, targets: ['enemy2', 'enemy4', 'enemy0'] });
    b.unit('enemy2').flags.dead = true;
    b.lockAndResolve();
    expect(b.log()).toContainEqual(expect.objectContaining({ type: 'actionStart', unitId: 'source',
      command: { type: 'skill', skillId: single.id, targets: ['enemy4', 'enemy0', 'enemy1'] } }));
    expect(b.unit('source').attrs.mp).toBe(60);
  });

  it.each([false, true])('溅射按攻击者的看破能力筛选隐身目标（看破 %s）', reveal => {
    const b = battle(single);
    if (reveal) b.unit('slow').passives = ['reveal'];
    b.applyStatus('slow', 'splash', 3);
    b.applyStatus('c', 'hidden', 3);
    b.lockAndResolve();
    expect(b.unit('b').attrs.hp).toBe(95);
    expect(b.unit('c').attrs.hp).toBe(reveal ? 95 : 100);
  });

  it('keeps a visible stealth target when the caster has reveal', () => {
    const b = battle(single);
    b.unit('slow').passives = ['reveal'];
    b.submit('a', { type: 'skill', skillId: hide.id, targets: [] });
    b.lockAndResolve();
    expect(b.unit('a').flags.dead).toBe(true);
    expect(b.log().some(e => e.type === 'retarget')).toBe(false);
  });

  it('does not bypass eligibility or charge for a lost target with no legal replacement', () => {
    const { b } = fixture({ ...single, targeting: { side: 'enemy', requireKind: 'player' } }, 150, [{ kind: 'player' }]);
    b.submit('source', { type: 'skill', skillId: single.id, targets: ['enemy0'] });
    b.unit('enemy0').flags.downed = true;
    b.lockAndResolve();
    expect(b.log()).toContainEqual(expect.objectContaining({ type: 'actionFailed', reason: 'no-target' }));
    expect(b.unit('source').attrs.mp).toBe(150);
    expect(b.log().some(e => e.type === 'retarget')).toBe(false);
  });

  it('redirects a heal within the allied pool when the ally goes down', () => {
    const heal: SkillDef = { ...single, targeting: { side: 'ally' }, effects: [{ type: 'heal', power: 10 }] };
    const b = battle(heal);
    b.unit('slow').attrs.hp = 50;
    b.unit('slow').attrs.maxHp = 100;
    b.unit('fast').flags.downed = true;
    b.lockAndResolve();
    expect(b.unit('slow').attrs.hp).toBe(60);
  });

  it('does not treat a newly applied status exclusion as disappearance', () => {
    const { b, mark } = fixture({ ...single, targeting: { side: 'enemy', excludeStatusKinds: ['marker'] } });
    b.submit('source', { type: 'skill', skillId: single.id, targets: ['enemy1'] });
    mark(1);
    b.lockAndResolve();
    expect(b.log()).toContainEqual(expect.objectContaining({ type: 'actionFailed', reason: 'no-target' }));
    expect(b.log().some(e => e.type === 'retarget')).toBe(false);
  });

  it('does not move later hits after the first hit kills the target', () => {
    const b = battle({ ...single, effects: [...strike.effects, ...strike.effects] });
    b.lockAndResolve();
    expect(b.unit('a').flags.dead).toBe(true);
    expect(b.unit('b').attrs.hp).toBe(100);
    expect(b.log().some(e => e.type === 'retarget')).toBe(false);
  });
});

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
      successEffects: [{ type: 'heal', power: 100, targeting: { side: 'ally', mode: 'lowestHp', count: 1, preferInjured: true } }],
      failureEffects: [{ type: 'heal', power: 70, targeting: { side: 'ally', mode: 'lowestHp', count: 2, preferInjured: true } }],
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
        { type: 'heal', power: 60, targeting: { side: 'self' }, when: { expression: 'fact.injured_snapshot==1' } },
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
