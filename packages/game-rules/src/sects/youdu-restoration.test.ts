import { readMemory } from '@daoyou/combat-core/memory';
import { statusesOf } from '@daoyou/combat-core/units';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createBattle, effectiveAttrs, restoreBattle } from '@daoyou/combat-core';
import type { Command, LineupUnit, SkillDef } from '@daoyou/combat-core/types';
import { COMBAT_V6_CHARACTER_BUILD_VERSIONS as versions } from '@daoyou/game-domain/combat';
import { YOUDU_SKILL_ID as Skill, YOUDU_STATUS_ID as Status, YOUDU_V6_DEFINITION as definition } from '@daoyou/game-content/sects/youdu';
import { daoyouRulesetV6 } from '../combat/daoyou/index.js';
import { combatV6Units } from '../combat/presentation.js';
import { replayRound, replaySeeker, startReplayTimeline } from '../combat/replay-timeline.js';

const base = definition.skills.map(({ definition }) => definition);
const counter: SkillDef = { id: 'test.counter', name: '反击', tags: ['spell'],
  targeting: { side: 'enemy' }, effects: [{ type: 'strike', kind: 'fixed', power: 20_000 }] };
const support: SkillDef = { id: 'test.art', name: '器诀', tags: ['art'],
  targeting: { side: 'self' }, costMp: 30, effects: [{ type: 'restoreMp', power: 1 }] };
const skills = [...base, counter, support];
const waiting = { type: 'defend' } as const;
const cast = (skillId: string, target: string): Command => ({ type: 'skill', skillId, targets: [target] });
type Battle = ReturnType<typeof createBattle>;
function fixture(level = 60, extras: LineupUnit[] = []) {
  const input = {
    versions, seed: 19, ruleset: daoyouRulesetV6, skills, statusDefs: definition.statuses,
    units: [
      { id: 's', name: '幽都', kind: 'player', side: 0, level: 180, tags: ['sect.youdu'], skills: base.map(skill => skill.id),
        skillLevels: Object.fromEntries(base.map(skill => [skill.id, level])),
        attrs: { hp: 10_000, maxHp: 10_000, mp: 1000, maxMp: 1000, speed: 1000, magicAtk: 600, healPower: 200 },
        resources: [{ id: 'combat.resource.rage', name: '战意', current: 130, max: 150 }] },
      { id: 'a', name: '队友', kind: 'player', side: 0, level: 90, skills: [support.id],
        attrs: { hp: 10_000, maxHp: 10_000, mp: 100, maxMp: 100, speed: 500, physicalAtk: 1000, physicalDef: 760 } },
      { id: 'pet', name: '灵兽', kind: 'pet', side: 0, ownerId: 's', attrs: { hp: 10_000, maxHp: 10_000 } },
      { id: 't', name: '敌人', kind: 'player', side: 1, skills: [counter.id, Skill.Insight],
        attrs: { hp: 4000, maxHp: 4000, mp: 1000, maxMp: 1000, speed: 10, physicalDef: 1000 } },
      ...extras,
    ] satisfies LineupUnit[],
  };
  return { battle: createBattle(input), input };
}
function round(battle: Battle, commands: Record<string, Command> = {}, capture?: Parameters<Battle['lockAndResolve']>[0]) {
  for (const unit of battle.state.units) {
    if (!unit.flags.dead && !unit.flags.downed) battle.submit(unit.id, commands[unit.id] ?? waiting);
  }
  battle.lockAndResolve(capture);
}

describe('幽都手游神通', () => {
  it('裂魂咒按心法解锁目标个数，只向首目标施加摄魂，少目标依实付费', () => {
    const others: LineupUnit[] = Array.from({ length: 5 }, (_, i) => ({
      id: 'e' + i, name: '敌援', side: 1, kind: 'npc', attrs: { hp: 40_000, maxHp: 40_000 },
    }));
    for (const [level, count] of [[59, 3], [60, 4], [69, 4], [70, 5], [89, 5], [90, 6]]) {
      const { battle } = fixture(level, others);
      round(battle, { s: cast(Skill.Edict, 't') });
      expect(battle.unit('s').attrs.mp).toBe(1000 - 35 * count);
      expect(statusesOf(battle.unit('t')).find(status => status.id === Status.Siphon)?.remainingRounds).toBe(3);
      expect(statusesOf(battle.unit('e0')).some(status => status.id === Status.Siphon)).toBe(false);
    }
    const { battle } = fixture(90);
    round(battle, { s: cast(Skill.Edict, 't') });
    expect(battle.unit('s').attrs.mp).toBe(965);
  });

  it('裂魂咒和摄魂保留首次施加、刷新和灵幡形态的战报及回放', () => {
    const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
    const summaries = ['spell', 'physical', 'npc', 'refresh', 'fallback'].map((mode, index) => {
      const { input } = fixture(90, [{ id: 'e', name: '敌援', side: 1, kind: 'npc', attrs: { hp: 40_000, maxHp: 40_000, physicalDef: 600 } }]);
      input.seed = 7214 + index;
      const actor = input.units[0];
      actor.attrs!.physicalAtk = 1400;
      actor.passives = ['youdu.passive.soul_judge.primary_def', 'youdu.passive.poison_master.long_siphon'];
      if (mode === 'npc') actor.kind = 'npc';
      if (mode === 'physical') {
        const edict = skills.find(skill => skill.id === Skill.Edict)!;
        actor.skillOverrides = [{ ...edict, tags: ['physical'], targeting: { ...edict.targeting, count: 3 } }];
      }
      if (mode === 'fallback') delete actor.skillLevels![Skill.Siphon];
      const battle = createBattle(input);
      const timeline = startReplayTimeline(battle.state, input.statusDefs, battle.log().length - 1);
      const play = (skill: string) => {
        const trace = replayRound(timeline, battle.state, input.statusDefs, battle.log().length - 1);
        round(battle, { s: cast(skill, 't') }, trace.capture);
        trace.finish(battle.snapshot(), battle.log().length - 1);
      };
      play(Skill.Edict);
      expect(statusesOf(battle.unit('t')).some(status => status.id === Status.Siphon)).toBe(mode !== 'npc');
      expect(statusesOf(battle.unit('e')).some(status => status.id === Status.Siphon)).toBe(false);
      if (mode === 'refresh') {
        battle.unit('s').skillLevels[Skill.Siphon] = 120;
        play(Skill.Siphon);
        expect(statusesOf(battle.unit('t')).find(status => status.id === Status.Siphon))
          .toMatchObject({ priority: 248, remainingRounds: 4 });
        expect(statusesOf(battle.unit('e')).find(status => status.id === Status.Siphon))
          .toMatchObject({ priority: 120, remainingRounds: 4 });
        play(Skill.Edict);
      }
      const snapshot = battle.snapshot();
      expect(replaySeeker(timeline)(timeline.frames.length).units).toEqual(combatV6Units(snapshot, input.statusDefs));
      const units = snapshot.units.map(unit => ({ ...unit, skillOverrides: {} }));
      return [mode, hash({ ...snapshot, units }), hash(battle.log()), hash(timeline)];
    });
    expect(summaries).toMatchInlineSnapshot(`
      [
        [
          "spell",
          "30459548db6468061d4216538cdd887e062f43729bbc330a70ce5d8ad2cbccb8",
          "280d176777d46a0afb2d494d36b41cf6dec7d224f4d9f7fc02db608059c42e26",
          "bd9fbac0a96d9835c4ec4305bde74beaf806fa8517f92862ecdaf315f7fdcdaa",
        ],
        [
          "physical",
          "7fdbd6f3df43645e39b0edc69bf2ee0e3c5f611fd43f7838e88b59a13d40c347",
          "d9e372fdda0c8e0d283410757eac1c6ad23997c2406825acba5809f420ed5137",
          "1d4df18641e2c0e84b384372beb152e1d54965431e631189e83973d2755dae9b",
        ],
        [
          "npc",
          "e0f02712e60036ac492bb38e4f3ab3ebccd129e287b31008e7de3e6e22583f49",
          "6d1ed46a6a15bcac74e2e55957f438ef8e5de5be55599fae83c343539c487d48",
          "08d577e23ace0a6203d6b2066e935296e87257421ef9031737eb7ea91b2b2e4a",
        ],
        [
          "refresh",
          "8c28c3efb045c765b2ed0ee12dd68fd0e663ccce06832d6aa255180f9361826f",
          "fb44378ce83a955659d9016e46f10db98fa1a400f61634f03ba7e26af4861df3",
          "e50349a002576ce19beb611d65acedd9f6465b1f8c991a63df1ea9703434c473",
        ],
        [
          "fallback",
          "314aec6941570f06911e6c99693675e90236cbdaa3148c5f8010330917cbc0f1",
          "f6b8823a9c1fa6663312394bb454df6e0a9670216ecf2d552c50f5ee455d4d0d",
          "a1a2b545914c2e9caea62b71d199f90f0159319b8c860d40eed4cb88d1ced7b6",
        ],
      ]
    `);
  });

  it('群疗使用敌方当前气血快照，灵兽无治疗，魂毒精确扣五次，恢复快照不重置期限', () => {
    const { battle, input } = fixture();
    for (const id of ['s', 'a', 'pet']) battle.unit(id).attrs.hp = 5000;
    round(battle, { s: cast(Skill.Wither, 't') });
    expect(battle.unit('s').attrs.mp).toBe(920);
    expect(battle.unit('s').attrs.hp).toBe(5429);
    expect(battle.unit('a').attrs.hp).toBe(5429);
    expect(battle.unit('pet').attrs.hp).toBe(5000);
    expect(battle.unit('t').attrs.hp).toBe(4000 - 542 - 180);
    const restored = restoreBattle(input, battle.snapshot(), battle.log());
    for (let i = 0; i < 5; i++) round(restored);
    expect(restored.unit('t').attrs.mp).toBe(850);
    expect(restored.unit('t').attrs.hp).toBe(4000 - 542 - 5 * 180);
    expect(statusesOf(restored.unit('t'))).toHaveLength(0);
  });

  it('同种子保留销魂蚀骨的魂毒抢跳、刷新、传染与群疗', () => {
    const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
    const modes = ['refresh', 'foreignStrong', 'foreignEqual', 'foreignWeak', 'guard', 'lethalTick', 'lethalHit'] as const;
    const summaries = modes.map((mode, index) => {
      const { input } = fixture(90, [
        { id: 'e1', name: '敌援', side: 1, kind: 'npc', attrs: { hp: 20_000, maxHp: 30_000 } },
        { id: 'e2', name: '敌援', side: 1, kind: 'npc', attrs: { hp: 30_000, maxHp: 30_000 } },
        { id: 'a2', name: '援手', side: 0, kind: 'player', slot: 0, attrs: { hp: 4000, maxHp: 10000 } },
      ]);
      input.units[0].slot = 4;
      input.seed = mode === 'refresh' ? 7 : 5900 + index;
      input.units[0].passives = ['poison_power', 'poison_tick', 'chain_poison', 'poison_mana', 'triage', 'rage_heal']
        .map(node => 'youdu.passive.poison_master.' + node);
      input.statusDefs = [...input.statusDefs, { id: 'test.guard', kind: 'test.guard', name: '拦截',
        category: 'buff', interceptHostileAction: true }];
      const battle = createBattle(input);
      const source = battle.unit('s');
      const target = battle.unit('t');
      source.attrs.hp = 4900;
      battle.unit('a').attrs.hp = 3800;
      battle.unit('pet').attrs.hp = 4000;
      battle.applyStatus('a', Status.Stealth, 3, 's');
      if (mode === 'guard') battle.applyStatus('t', 'test.guard', 3);
      if (mode === 'refresh' || mode === 'lethalTick' || mode.startsWith('foreign')) {
        const owner = mode === 'refresh' || mode === 'lethalTick' ? 's' : 'e1';
        battle.applyStatus('t', Status.Poison, mode === 'foreignStrong' ? 6 : mode === 'refresh' ? 2 : 5, owner);
        statusesOf(target).find(status => status.id === Status.Poison)!.tickSkillLevel = mode === 'foreignWeak' ? 89 : 90;
      }
      if (mode === 'lethalTick' || mode === 'lethalHit') target.attrs.hp = 50;
      const timeline = startReplayTimeline(battle.state, input.statusDefs, battle.log().length - 1);
      const trace = replayRound(timeline, battle.state, input.statusDefs, battle.log().length - 1);
      round(battle, { s: cast(Skill.Wither, 't') }, trace.capture);
      const snapshot = battle.snapshot();
      trace.finish(snapshot, battle.log().length - 1);
      expect(source.resources[0].current).toBe(138);
      expect(battle.unit('a').attrs.hp).toBeGreaterThan(3800);
      expect(battle.unit('pet').attrs.hp).toBe(4000);
      if (mode === 'refresh') {
        expect(statusesOf(target).find(status => status.id === Status.PoisonMana)?.advancedTickRound).toBe(1);
        expect(statusesOf(battle.unit('e2')).some(status => status.id === Status.PoisonMana)).toBe(true);
      }
      if (mode === 'foreignStrong' || mode === 'foreignEqual') expect(statusesOf(target).find(status => status.kind === 'youdu.poison')?.sourceId).toBe('e1');
      if (mode === 'foreignWeak') expect(statusesOf(target).find(status => status.kind === 'youdu.poison')?.sourceId).toBe('s');
      expect(replaySeeker(timeline)(timeline.frames.length).units).toEqual(combatV6Units(snapshot, input.statusDefs));
      return [mode, hash(snapshot), hash(battle.log()), hash(timeline)];
    });
    expect(summaries).toMatchInlineSnapshot(`
      [
        [
          "refresh",
          "067773526a59b68037f921d6da183abf1b05d1b38a84c141b9785ce16a905880",
          "01bdefd3022d3e37bfb615fc5ad36f6e1c70545632ee0e1a97fb85c910d496d5",
          "149c8a988126be7ffa220778d07d6121add2687b18f631d481994a8625c4b730",
        ],
        [
          "foreignStrong",
          "58ea99883bce8eaa2407ef8178eb3f6bcfe62cda0f620790fbddacf58d543bca",
          "2e81313e356fe6c044c17dc1aa7c7ccada6fab67a8f9cbe308338f9b6bf25354",
          "ab5c7624acee92fa77756c0c4adc80f1663cc410c18363e890f18cdee0fd5bee",
        ],
        [
          "foreignEqual",
          "1e4e6abfd0fbba18af99c931788ca99ba53fdef0561b95cb6969d7703655637a",
          "3cdc3ffa96d7b8d2e65200767c96cfa9ce933d0d2a3b9da8849fe2ac73f50fe6",
          "3565124994b278a26c67814e85ef46383ef1442c27bc17062581da45259ae779",
        ],
        [
          "foreignWeak",
          "e1325d200ea5067c49ff057ce58008c6f17426428ee02c87a552f755cc03e7ea",
          "e06854c3666698fe4aa5250bc230e619cf8ff12e21c10e79e90f0831ae328637",
          "6282e7538fdb606961e16cc68886f5f07c49e7340c68456375749d74721d99e7",
        ],
        [
          "guard",
          "bd36c19b749dea1a09a17872160954e03e2f595debf7d39eb85a48ecc0ba710b",
          "e7202eb654bd657ac13fcab8fd5861c3fc24164a62e145ad987baf97f1c25d15",
          "22349adff5e8e8ea277c844541a94a8ff626311083e83f6c087fa155f499247a",
        ],
        [
          "lethalTick",
          "bb31c2f9dc7f871e203f9d8afbaa7cc79eaff5175042e9bbe678500c4dd8e2d9",
          "dd29d49a52b28f94766588d8a70b7e23de59b0588f53d4cb0da79c324f935502",
          "5140212a89205b65f1cc2b158ce3aa51b75843e234f0680a60b7d50e5f0bf3be",
        ],
        [
          "lethalHit",
          "9ffe0d75f7447d8758a012d43097f7af96f9b25deb89a37a3e5c0532c0f3f6ff",
          "48f7aa371fd4a56738f3ddf20a2682f868d2779ba35d1c321502aa3ce802e880",
          "5f735dbac420c02232c9ff1dabce1478a1fa58f8b7c65335a27d84228ab1ea29",
        ],
      ]
    `);
  });

  it('同种子保留睚眦首次符合命中的判定和断魄每轮一次追伤', () => {
    const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
    const sweep: SkillDef = { id: 'test.sweep', name: '连击', tags: ['physical'], targeting: { side: 'enemy', mode: 'all' },
      effects: [{ type: 'strike', kind: 'physical', hits: 2 }] };
    const paths = definition.paths.flatMap(path => path.nodes.flatMap(node => node.passives ?? [])).map(skill => skill.definition);
    const modes = ['strike', 'normal', 'finisher', 'normalFinisher'] as const;
    const summaries = modes.map(mode => {
      const { input } = fixture(90, [{ id: 'e', name: '敌援', side: 1, kind: 'npc', attrs: { hp: 30_000, maxHp: 30_000 } }]);
      input.skills = [...skills, sweep, ...paths];
      input.seed = mode === 'normal' ? 13 : 7;
      input.units[0].attrs!.physicalAtk = 750;
      input.units[0].attrs!.hit = 10;
      input.units[0].skills!.push(sweep.id);
      input.units[0].passives = ['poison_strike', 'poison_finisher', 'poison_mana'].map(id => 'youdu.passive.poison_master.' + id);
      const battle = createBattle(input);
      const finisher = mode === 'finisher' || mode === 'normalFinisher';
      if (finisher) battle.applyStatus('t', Status.Poison, 4, 's');
      const timeline = startReplayTimeline(battle.state, input.statusDefs, battle.log().length - 1);
      const capture = replayRound(timeline, battle.state, input.statusDefs, battle.log().length - 1);
      let recordedFinisher: number | undefined;
      round(battle, { s: mode === 'normal' || mode === 'normalFinisher' ? { type: 'attack', target: 't' } : cast(sweep.id, 't') }, (state, seq) => {
        recordedFinisher = readMemory(state.units.find(unit => unit.id === 's'), 'youdu_poison_finisher');
        capture.capture(state, seq);
      });
      const snapshot = battle.snapshot();
      capture.finish(snapshot, battle.log().length - 1);
      const log = battle.log();
      expect(log.filter(event => event.type === 'chanceResolved' && event.branchId === 'youdu.poison_strike')).toHaveLength(mode === 'normalFinisher' ? 0 : 1);
      expect(recordedFinisher).toBe(mode === 'normal' ? undefined : 1);
      expect(readMemory(battle.unit('s'), 'youdu_poison_finisher')).toBeUndefined();
      if (!finisher) expect(statusesOf(battle.unit('t')).find(status => status.id === Status.PoisonMana)?.tickSkillLevel).toBe(90);
      expect(replaySeeker(timeline)(timeline.frames.length).units).toEqual(combatV6Units(snapshot, input.statusDefs));
      return [mode, hash(snapshot), hash(log), hash(timeline)];
    });
    expect(summaries).toMatchInlineSnapshot(`
      [
        [
          "strike",
          "e76e30744960dd99d30891f03ff7ed187d188c504271619dac4612ffd91895d7",
          "72684aa8c4bd574d999d075064a298fc557198688917a66829eef5412fd04ed9",
          "8d81a1786c0caedb2a6a303ac96c9f0ecb06fe7cfe6524752599254988153d89",
        ],
        [
          "normal",
          "b82eda6a3e52b4636edf021a64e7dfb93c05f1a9f88a6d1b0d09f151ab4d15ca",
          "a13b6441c4a844efa5be5ecbda2d2abfed73c3264c2de72db4d35fb84377c71d",
          "b5452191ac592d353084c248002ab6b2933d6cead77be2bea0b641a18baf8422",
        ],
        [
          "finisher",
          "180f11b6dc905202aba3fd97baf4308acc40387f92a0dc384a7b14b1f03d8e2d",
          "5707f76adb42e5f968ee126620e93aaf68f7f4bfe8cb2f5bd84330ec98721455",
          "1b88ad532b9df1f178ad6a4a881e6a1a943f65b19b3a1dbe69a059c5bc5d2f0b",
        ],
        [
          "normalFinisher",
          "b95499dd50dd4479f939385b99300e02003cc62efbe1876280fb2b5f1da31848",
          "1bb9e9cb46d441252c79e9e8948670fef296fba44ce84504234bbe18315a79f8",
          "f47cc2683f59505fc1b7e1c03f92ce2db0885a85d388b0b1aa36c74d59cedc42",
        ],
      ]
    `);
  });

  it('同种子保留魂毒、隐匿、禁锢和施术者退场时的结果修正', () => {
    const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
    const fixed: SkillDef = { id: 'test.fixed', name: '定额攻击', tags: ['spell'], targeting: { side: 'enemy' },
      effects: [{ type: 'strike', kind: 'fixed', power: 1000 }] };
    const heal = (fixedBase: boolean): SkillDef => ({ id: 'test.heal', name: '回复', tags: ['support'], targeting: { side: 'self' },
      effects: [{ type: 'heal', power: 1000, fixedBase, includeHealPower: false }] });
    const passives = definition.paths.flatMap(path => path.nodes.flatMap(node => node.passives ?? [])).map(skill => skill.definition);
    const modes = ['physical', 'applierDown', 'fixed', 'heal', 'fixedHeal'] as const;
    const summaries = modes.map(mode => {
      const { input } = fixture();
      input.seed = 23;
      input.skills = [...skills, ...passives, fixed, heal(mode === 'fixedHeal')];
      input.units[0].passives = ['youdu.passive.soul_judge.eye_strike', 'youdu.passive.soul_judge.bound', 'youdu.passive.poison_master.poison_wound'];
      input.units[1].passives = ['youdu.passive.poison_master.breach', 'youdu.passive.poison_master.veil_strike'];
      input.units[1].skills!.push(fixed.id, 'test.heal');
      input.units[1].attrs!.hit = 10;
      input.units[3].passives = ['youdu.passive.poison_master.yellow_spring'];
      const battle = createBattle(input);
      const target = battle.unit('t');
      target.attrs.hp = 10_000;
      target.attrs.maxHp = 10_000;
      if (mode === 'physical' || mode === 'applierDown') {
        for (const id of [Status.Insight, Status.Sacrifice, Status.Stealth]) battle.applyStatus('a', id, 4, 's');
        for (const id of [Status.Siphon, Status.SoulSeal, Status.Stealth]) battle.applyStatus('t', id, 4, 's');
      }
      const healing = mode === 'heal' || mode === 'fixedHeal';
      battle.applyStatus('a', Status.Poison, 4, healing ? 's' : 't');
      if (healing || mode === 'applierDown') {
        battle.unit('s').flags.downed = true;
        battle.unit('s').attrs.hp = 0;
        battle.unit('a').attrs.hp = 2000;
      }
      const timeline = startReplayTimeline(battle.state, input.statusDefs, battle.log().length - 1);
      const trace = replayRound(timeline, battle.state, input.statusDefs, battle.log().length - 1);
      round(battle, { a: healing ? cast('test.heal', 'a') : mode === 'fixed' ? cast(fixed.id, 't') : { type: 'attack', target: 't' } }, trace.capture);
      const snapshot = battle.snapshot();
      trace.finish(snapshot, battle.log().length - 1);
      if (mode === 'fixed') expect(target.attrs.hp).toBe(9030);
      if (healing) expect(battle.unit('a').attrs.hp).toBeGreaterThan(2000);
      expect(replaySeeker(timeline)(timeline.frames.length).units).toEqual(combatV6Units(snapshot, input.statusDefs));
      return [mode, hash(snapshot), hash(battle.log()), hash(timeline)];
    });
    expect(summaries).toMatchInlineSnapshot(`
      [
        [
          "physical",
          "bc53bc2218ef1c158f864a7da145fbffef71de953fe7c6d568b3350c0bab4ff4",
          "ec4934c22e7ed6d2f1665c4610621d26a80b565ae3070eea0936dcdd90307991",
          "12f434d9987ad0b9fa31f472653d6159b1e1ebb12153be031f3d8bb17f54e7df",
        ],
        [
          "applierDown",
          "38ee59f364c1c848838d09f6cd2f019e82b8f562727f91f023f043eadba5eb2c",
          "d93b58236ac93fd75efcfadfcad6b238a786f650c21273b91c827d42c34e65ec",
          "450d71bc8d1726751c4793c86098242dd754dd12afce72a6b9809d4766135c33",
        ],
        [
          "fixed",
          "e0f5dad28e8cb84ecd88e612d96db764f2cfb93af1752cd05834dbe5f3e8fdb8",
          "fa302f7357671c7fb17113e6857d78ba933ec38bd36df9b52aa1445ebdc98767",
          "61f9806b0f16235a239cef8d86b7b2360c07d6c8a319af2ee28730a1c38db213",
        ],
        [
          "heal",
          "58e740e6c9a624badbc4584470db1f99d5fb2c90ece7360abc9fff47338fe097",
          "d5f8076a9fdd4521737d6cfc1be64226cd67636856080626ca6902c7b1efb08f",
          "8f7d1ee46ce98171ace7ecd01d6d7c6f102e950755968258be455cb6624005de",
        ],
        [
          "fixedHeal",
          "48003f935c16045d3a56c85db9e08254f3dbd24867035d4ab77ded443806c1a4",
          "1a65cf1cca10f33edac1bb4602d917e9a56c77a740955b92621200a88a846aa3",
          "833251525aad861c4b60890d76e56fc5b3d11e8287c620f1f157df9aee3aaf46",
        ],
      ]
    `);
  });

  it('幽影遁可给队友，器诀结算前显形，四回合间隔照常持续', () => {
    const { battle, input } = fixture(90);
    battle.unit('s').passives.push('youdu.passive.soul_judge.deep_veil', 'youdu.passive.soul_judge.veil_heal');
    battle.unit('a').attrs.hp = 8000;
    const timeline = startReplayTimeline(battle.state, input.statusDefs, battle.log().length - 1);
    const play = (commands: Record<string, Command> = {}) => {
      const trace = replayRound(timeline, battle.state, input.statusDefs, battle.log().length - 1);
      round(battle, commands, trace.capture);
      trace.finish(battle.snapshot(), battle.log().length - 1);
    };
    play({ s: cast(Skill.Stealth, 'a') });
    expect(effectiveAttrs(battle.unit('a')).physicalDef).toBe(684);
    expect(effectiveAttrs(battle.unit('a')).physicalAtk).toBe(1072);
    expect(battle.queryCommands('t').attackTargetIds).not.toContain('a');
    play({ a: cast(support.id, 'a') });
    expect(battle.queryCommands('t').attackTargetIds).toContain('a');
    expect(battle.queryCommands('s').skills.find(skill => skill.skillId === Skill.Stealth)?.selectableTargetIds).not.toContain('a');
    play();
    play();
    expect(battle.queryCommands('s').skills.find(skill => skill.skillId === Skill.Stealth)?.selectableTargetIds).toContain('a');
    const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
    expect([hash(battle.log()), hash(timeline), battle.snapshot().rngState]).toMatchInlineSnapshot(`
      [
        "33fe73420a545d13cb93283108ea511a2cf20d0242cab0259158276265e35239",
        "e64d4da655424d881deca72c749459b3dec448136f1a1382b07d981752e9f4d6",
        1831565832,
      ]
    `);
    expect(replaySeeker(timeline)(timeline.frames.length).units).toEqual(combatV6Units(battle.snapshot(), input.statusDefs));
  });

  it('拘灵术先附禁锢再伤害，二级中毒延时，休息时不能攻击', () => {
    const { battle } = fixture(90);
    round(battle, { s: cast(Skill.Wither, 't') });
    battle.unit('t').attrs.hp = 20;
    round(battle, { s: cast(Skill.SoulSeal, 't') });
    expect(battle.unit('s').resources[0].current).toBe(0);
    expect(battle.unit('s').flags.skipNextAction).toBe(true);
    expect(battle.unit('t').flags.downed).toBe(true);
    const log = battle.log();
    expect(log.findIndex(event => event.type === 'statusApplied' && event.statusId === Status.SoulSeal && event.duration === 6))
      .toBeLessThan(log.findIndex(event => event.type === 'unitDowned' && event.unitId === 't'));
  });

  it('同种子保留拘灵术施禁、调息、击倒返还和魂毒传播', () => {
    const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
    const cases = [
      { mode: 'transmit', seed: 7, level: 120 },
      { mode: 'refund', seed: 19, level: 120 },
      { mode: 'longerLock', seed: 19, level: 120 },
      { mode: 'intercepted', seed: 7, level: 120 },
      { mode: 'pve', seed: 23, level: 89 },
      { mode: 'unpoisoned', seed: 23, level: 120 },
    ];
    const summaries = cases.map(({ mode, seed, level }) => {
      const extras: LineupUnit[] = ['e1', 'e2', 'e3'].map(id => ({ id, name: '敌援', side: 1, kind: 'npc',
        attrs: { hp: 40_000, maxHp: 40_000 } }));
      const { input } = fixture(level, extras);
      input.seed = seed;
      input.units[0].passives = [
        ...['judgment_refund', 'marked_strike', 'judge_power', 'transmit'].map(id => 'youdu.passive.soul_judge.' + id),
        'youdu.passive.poison_master.venom_strike',
      ];
      if (mode === 'pve') input.units.find(unit => unit.id === 't')!.kind = 'npc';
      input.statusDefs.push({ id: 'test.guard', kind: 'test.guard', name: '拦截', category: 'buff', interceptHostileAction: true });
      const battle = createBattle(input);
      if (mode !== 'unpoisoned') battle.applyStatus('t', Status.Poison, 6, 's');
      battle.applyStatus('e1', Status.Poison, 3, 's');
      for (const id of ['e2', 'e3']) battle.applyStatus(id, Status.PoisonMana, 5, 's');
      if (mode === 'longerLock') battle.applyStatus('t', Status.SoulSeal, 8, 'a');
      if (mode === 'intercepted') battle.applyStatus('t', 'test.guard', 3);
      if (mode === 'refund' || mode === 'longerLock') battle.unit('t').attrs.hp = 20;
      if (mode === 'refund') battle.applyStatus('t', Status.Siphon, 4, 's');
      const timeline = startReplayTimeline(battle.state, input.statusDefs, battle.log().length - 1);
      const trace = replayRound(timeline, battle.state, input.statusDefs, battle.log().length - 1);
      round(battle, { s: cast(Skill.SoulSeal, 't') }, trace.capture);
      const snapshot = battle.snapshot();
      trace.finish(snapshot, battle.log().length - 1);
      expect(battle.unit('s').flags.skipNextAction).toBe(true);
      expect(battle.unit('s').resources[0].current).toBe(mode === 'refund' ? 20 : 0);
      if (mode === 'transmit') {
        expect(statusesOf(battle.unit('e2')).some(status => status.id === Status.SoulSeal)).toBe(true);
        expect(statusesOf(battle.unit('e3')).some(status => status.id === Status.SoulSeal)).toBe(false);
      }
      if (mode === 'longerLock') expect(statusesOf(battle.unit('t')).find(status => status.id === Status.SoulSeal)?.sourceId).toBe('a');
      if (mode === 'intercepted') expect(statusesOf(battle.unit('t')).some(status => status.id === Status.SoulSeal)).toBe(false);
      expect(replaySeeker(timeline)(timeline.frames.length).units).toEqual(combatV6Units(snapshot, input.statusDefs));
      return [mode, hash(snapshot), hash(battle.log()), hash(timeline)];
    });
    expect(summaries).toMatchInlineSnapshot(`
      [
        [
          "transmit",
          "6d3a4a2d8e15656b9ccb52f0df541003d9f7a7c12e6493f90adcbbc9d4f4fb3d",
          "e831332f51f62590f3e1e10732bbc4e7546417aa70d68dc051690856cc77dfea",
          "03c8dd00f282337c99fc0c4cf377f5afa794c0a1cce50120436e0d36df8abd0d",
        ],
        [
          "refund",
          "c1b64ecc43ba2a1880f3646670a24cb6b0dca1d6aa700b0fd1d8c59f50dbfded",
          "f555e40c8c5f846a2aedc6d4b0a602d1d40f93f8e6cc3e49d6fbeac59920dd4e",
          "e113a1acc714470107db777059499c991462d1d914c7ad65de1caf42341e47a7",
        ],
        [
          "longerLock",
          "9db8498908cc3c9ace30ecd240249e53cbd5323cc0377bf7e74af20bdd1ab65d",
          "e0650708e83cc64a65179f96a1e154c48c7e2d7d20ba82f223d634bfa9b89bb5",
          "027081b2d5beb88893a8fdb668e68655a09128c564b8abdbd241fd84e838451c",
        ],
        [
          "intercepted",
          "9367cc9d3929fe135e4f788e60697fe1c58f5036fb422980b1de78b0a4bf53c2",
          "c32f313bf94d2865b7298e7a1a197f985d9a5a644c024290fa602510ced91197",
          "eb3246d0f7fd036d6ba5080784505142fbd58ce7208d01121f2c8243fe53fccc",
        ],
        [
          "pve",
          "2db8189d8e57cc13272b868f10b8ddc5b7e37289cc8adbf847ed4c5083d86829",
          "ac35ea2959a9b44770015753fe86a931eb60c36d13f2f49b84a887d9c3e04399",
          "f6609bd1e1bf57ae66c186c3f96cf3e8d188a6916de68f2f1488627d64ae48e0",
        ],
        [
          "unpoisoned",
          "7091bff188d4a643656cdb16844cadf1faf70574075afc1d5c7d98399548e567",
          "840b65e9136c627153cf6eb473ef3219794bdd4b5d43d6d918b6f1dca57ad256",
          "9f76fc6911a55a93454ebb8448881aab4083c44e5e0122fb76d05b96c141c4d6",
        ],
      ]
    `);
  });
});
