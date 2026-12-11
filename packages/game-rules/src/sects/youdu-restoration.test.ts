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
      expect(battle.unit('t').statuses.find(status => status.id === Status.Siphon)?.remainingRounds).toBe(3);
      expect(battle.unit('e0').statuses.some(status => status.id === Status.Siphon)).toBe(false);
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
      expect(battle.unit('t').statuses.some(status => status.id === Status.Siphon)).toBe(mode !== 'npc');
      expect(battle.unit('e').statuses.some(status => status.id === Status.Siphon)).toBe(false);
      if (mode === 'refresh') {
        battle.unit('s').skillLevels[Skill.Siphon] = 120;
        play(Skill.Siphon);
        expect(battle.unit('t').statuses.find(status => status.id === Status.Siphon))
          .toMatchObject({ priority: 248, remainingRounds: 4 });
        expect(battle.unit('e').statuses.find(status => status.id === Status.Siphon))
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
          "63126b3afa76ff134c68379701098ef459b1be917d14e17475705e8ea651d59c",
          "a8506233c7b2a1d12232ddc1898810fd916679a9a11b1f3afc7a4d4964c961d7",
          "bd9fbac0a96d9835c4ec4305bde74beaf806fa8517f92862ecdaf315f7fdcdaa",
        ],
        [
          "physical",
          "dc15673b1df48721f8f7b26a0e4d3f517d6e322f394e169095aefb871d880841",
          "2c372d9683ccd86a3919f22359ade99eedbb972cd395c999987086062d698aa7",
          "1d4df18641e2c0e84b384372beb152e1d54965431e631189e83973d2755dae9b",
        ],
        [
          "npc",
          "996e0c596e4305c106854df9f3f7a8759e51355ef743c22f9cd5d6d3ff6bebd0",
          "7042d74b09070959648e2fc24271f76e739eb9d89433c43982cbe57bc87618ea",
          "08d577e23ace0a6203d6b2066e935296e87257421ef9031737eb7ea91b2b2e4a",
        ],
        [
          "refresh",
          "09ac6165e736987c3f072b39145585ad0582aa2c878d309415eb2550d2ce4a32",
          "d46e1eb02df9003e920b1e5ca90df8a5589317e404e2197fa6c770828388dd71",
          "e50349a002576ce19beb611d65acedd9f6465b1f8c991a63df1ea9703434c473",
        ],
        [
          "fallback",
          "c51ab346e0950a526d6f2c7dc58d530b7a8ae91ee7b545952bfd07adaffc9a19",
          "0e7baaa3e91f4eba82da7554d101878bbefb9ad47514f9c97f6c3f5e7e635bc9",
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
    expect(restored.unit('t').statuses).toHaveLength(0);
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
        target.statuses.find(status => status.id === Status.Poison)!.tickSkillLevel = mode === 'foreignWeak' ? 89 : 90;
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
        expect(target.statuses.find(status => status.id === Status.PoisonMana)?.advancedTickRound).toBe(1);
        expect(battle.unit('e2').statuses.some(status => status.id === Status.PoisonMana)).toBe(true);
      }
      if (mode === 'foreignStrong' || mode === 'foreignEqual') expect(target.statuses.find(status => status.kind === 'youdu.poison')?.sourceId).toBe('e1');
      if (mode === 'foreignWeak') expect(target.statuses.find(status => status.kind === 'youdu.poison')?.sourceId).toBe('s');
      expect(replaySeeker(timeline)(timeline.frames.length).units).toEqual(combatV6Units(snapshot, input.statusDefs));
      return [mode, hash(snapshot), hash(battle.log()), hash(timeline)];
    });
    expect(summaries).toMatchInlineSnapshot(`
      [
        [
          "refresh",
          "abfeaf1591a843e6bbb7fafb35376d097fba7ab437f7ff0904e363049637d19c",
          "2944289beb4b68a5f92f1af9b2e4f653994d9f9f60e317acbea2e7ed6e13b7a9",
          "149c8a988126be7ffa220778d07d6121add2687b18f631d481994a8625c4b730",
        ],
        [
          "foreignStrong",
          "77906b8ac7ed4246c6832ec1133deca984c139beb1c6e1817bd39ac2cafe13fa",
          "687d9bba9c1506a2fa01961bdd77be453dce36ceb4bbd7a3e1b2c17339ce0751",
          "ab5c7624acee92fa77756c0c4adc80f1663cc410c18363e890f18cdee0fd5bee",
        ],
        [
          "foreignEqual",
          "7056852a14995a16d31773560f577eaa8498893542af600fb0d4ab96cb5638ae",
          "0f42643f0a6f0c199d14ad9eb0a7683dce305d3526232b79ad73da12b977913d",
          "3565124994b278a26c67814e85ef46383ef1442c27bc17062581da45259ae779",
        ],
        [
          "foreignWeak",
          "634cd900d6944a26d205e244e29a0afe10b86e04ca1fa9baa64766ee91d2bdf4",
          "3d30e8c12c7fda1f9530970886d35cac41f8b02644a0ed6863d8d68974a36667",
          "6282e7538fdb606961e16cc68886f5f07c49e7340c68456375749d74721d99e7",
        ],
        [
          "guard",
          "6da2543405cd06dcb254d6a224b7b6268277a92fa5dc0987b92b8ced889d7380",
          "672eb6ccb26475acb2a6b5bfd40a5bc1c19c3a070453923d9f9d0e58f6809203",
          "22349adff5e8e8ea277c844541a94a8ff626311083e83f6c087fa155f499247a",
        ],
        [
          "lethalTick",
          "0a25f1e3d21afba1cd260c11ad25677dc3f38660fb820a9d08a9186ceffa1997",
          "2a76f687e6bf489bf47e0a531bb342efc73066fa4cdbbbc66a3f4b74c1f4d5a5",
          "5140212a89205b65f1cc2b158ce3aa51b75843e234f0680a60b7d50e5f0bf3be",
        ],
        [
          "lethalHit",
          "4e81f97dffba9be14f0d1e4d606a036b3333b17ed61fbd9b2663ee3d2ef20da2",
          "3fcd6e106ce23afa1d9cfc4c0615a569bbee4613b27a85d37b41671f977a887c",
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
      round(battle, { s: mode === 'normal' || mode === 'normalFinisher' ? { type: 'attack', target: 't' } : cast(sweep.id, 't') }, capture.capture);
      const snapshot = battle.snapshot();
      capture.finish(snapshot, battle.log().length - 1);
      const log = battle.log();
      expect(log.filter(event => event.type === 'chanceResolved' && event.branchId === 'youdu.poison_strike')).toHaveLength(mode === 'normalFinisher' ? 0 : 1);
      expect(battle.unit('s').combatFacts!.youdu_poison_finisher).toBe(mode === 'normal' ? undefined : 1);
      if (!finisher) expect(battle.unit('t').statuses.find(status => status.id === Status.PoisonMana)?.tickSkillLevel).toBe(90);
      expect(replaySeeker(timeline)(timeline.frames.length).units).toEqual(combatV6Units(snapshot, input.statusDefs));
      return [mode, hash(snapshot), hash(log), hash(timeline)];
    });
    expect(summaries).toMatchInlineSnapshot(`
      [
        [
          "strike",
          "438528c9a1e554c08377cc83554382b6a183fca0ccdfca751d853d2ff3ef70e6",
          "7b95f6ab4a236ea0ac8712d66352a0f946d3e0b4fc637cdd916f7f54d9ec5b10",
          "8d81a1786c0caedb2a6a303ac96c9f0ecb06fe7cfe6524752599254988153d89",
        ],
        [
          "normal",
          "e72bcf2e592abd4827160c08304f5db5cb75533a28e74cb3483ae9772910ba69",
          "bd2f87ff8ca9323fcb2dc339a3fdf979e59eca783203b8091982ea92780c1c4f",
          "b5452191ac592d353084c248002ab6b2933d6cead77be2bea0b641a18baf8422",
        ],
        [
          "finisher",
          "ab8192b6fbd3d9680cde13db520923dd625a5d03710927e4e421ec06d5d898ac",
          "b46e325c4b44b00a2863fb8bc243b57f25bd8bc4c6bd2e282ce9fd1a2660c6df",
          "1b88ad532b9df1f178ad6a4a881e6a1a943f65b19b3a1dbe69a059c5bc5d2f0b",
        ],
        [
          "normalFinisher",
          "7890a85110b951634b68545490722ac0423e3fa3e5b31fce2badacf179b53a4a",
          "a913656b6a30f26d8d71f6fb40d7346da4ce86084726143121295a5f4fa19021",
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
          "e45323f578eb7eff2eb0368c8923cb29fbbe78d7176d1acdd407102b44cc63fc",
          "c5bc14cbec9cc8f8226900540efffcba7759f7fba1df661eba8a35b5aa799c6e",
          "12f434d9987ad0b9fa31f472653d6159b1e1ebb12153be031f3d8bb17f54e7df",
        ],
        [
          "applierDown",
          "3867e15129595ae8a1d769276d562af22335703be05a6216384d54199a21aa8b",
          "1df93db373ce7ca97a9b86b8b26db77e25104f9fae17388a264ef64622b3e34a",
          "450d71bc8d1726751c4793c86098242dd754dd12afce72a6b9809d4766135c33",
        ],
        [
          "fixed",
          "02be361364aeaa5ccef10ee44df7024189e51df54da4931c47b8470a4fca22a7",
          "6851516f232a7711202b1b11b8cd193a61115d3bc8499de3c433df5a9dab2ad9",
          "61f9806b0f16235a239cef8d86b7b2360c07d6c8a319af2ee28730a1c38db213",
        ],
        [
          "heal",
          "3d2c7883036842016a20df5bb843029aa8535f48647a7b4bba53d837e98331bc",
          "6e4b29a335a18b549189c00f367b125e9bd47d715db136b5b086616029123c7e",
          "8f7d1ee46ce98171ace7ecd01d6d7c6f102e950755968258be455cb6624005de",
        ],
        [
          "fixedHeal",
          "91f8a48fff26806ecd4ee06703578d795a973302d279e54019ea4dd7349603ed",
          "efd65854f290bc9bf46d299981ab40a21fa18c11371b933134c25962d09e9a0e",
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
        "7d690297960f4508a95c83f598fe0c00dabcd50ecc13a377161a9a50c4119c80",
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
        expect(battle.unit('e2').statuses.some(status => status.id === Status.SoulSeal)).toBe(true);
        expect(battle.unit('e3').statuses.some(status => status.id === Status.SoulSeal)).toBe(false);
      }
      if (mode === 'longerLock') expect(battle.unit('t').statuses.find(status => status.id === Status.SoulSeal)?.sourceId).toBe('a');
      if (mode === 'intercepted') expect(battle.unit('t').statuses.some(status => status.id === Status.SoulSeal)).toBe(false);
      expect(replaySeeker(timeline)(timeline.frames.length).units).toEqual(combatV6Units(snapshot, input.statusDefs));
      return [mode, hash(snapshot), hash(battle.log()), hash(timeline)];
    });
    expect(summaries).toMatchInlineSnapshot(`
      [
        [
          "transmit",
          "c875181f24dd6e6ed855fd94c56f6003bab2bf3958a269cf3cf21acd3c915c70",
          "b4d5d4d4b731b80e5eb49a8d387eb1117e00cb96e27818663d643402faade1cf",
          "03c8dd00f282337c99fc0c4cf377f5afa794c0a1cce50120436e0d36df8abd0d",
        ],
        [
          "refund",
          "0f88ece78cc87f0224f1ecb0a70ed5c187c46a71d1f8dccce1e720ba1e4ac3b2",
          "e443ef3196f17d13991b317b7959762da820843dd916909a565147afda0c0491",
          "e113a1acc714470107db777059499c991462d1d914c7ad65de1caf42341e47a7",
        ],
        [
          "longerLock",
          "6b7f87d53f3642f5695da6819a42f3054fece9961263310731534a8a2d7975ac",
          "9f9f0c80a01dbbc8861109c7cccd3822092b6385a75c902373e80951ea705714",
          "027081b2d5beb88893a8fdb668e68655a09128c564b8abdbd241fd84e838451c",
        ],
        [
          "intercepted",
          "39e3289e943ff5ef384bc3ed991b34d46a6dd4410dc38ff13af02b839f962ea3",
          "84a03c0c5298ef449006963becd2d28cc680e99cb81ec98bdfc76f5213aaa83f",
          "eb3246d0f7fd036d6ba5080784505142fbd58ce7208d01121f2c8243fe53fccc",
        ],
        [
          "pve",
          "36481c70282411325f5c6c5ee3975ba206330f396ca53cc7a41c2f0333c26a6c",
          "51b844920a84a5c837ea6dc0d77b767ea0f7c1be82c5e212e4fbfb1f9adaa04f",
          "f6609bd1e1bf57ae66c186c3f96cf3e8d188a6916de68f2f1488627d64ae48e0",
        ],
        [
          "unpoisoned",
          "21a58289adfe97126b2397f819ee7297ccf6c139efc220402424893c99b86466",
          "e192ec18503fc13ac307262e733f1ab7fe0445adfabd350ea872341edfaf8470",
          "9f76fc6911a55a93454ebb8448881aab4083c44e5e0122fb76d05b96c141c4d6",
        ],
      ]
    `);
  });
});
