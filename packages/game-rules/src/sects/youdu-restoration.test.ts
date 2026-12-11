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
          "c0068b4883c738021bcc84e2c49f9703885d9d1ca76477bea50b5acfbc2e0207",
          "88785c74378b160c4ed2dd2477daadee5e823c22d0a207acf6e9354f9da569e3",
          "bd9fbac0a96d9835c4ec4305bde74beaf806fa8517f92862ecdaf315f7fdcdaa",
        ],
        [
          "physical",
          "8d19779c679a1c8db91511a21b1831da464a6146aaebb8a0fc02f5151a7c5371",
          "1ffc1f7a9295cdbccf733c7dfbff86f671ecfe89696eeb46546bb05288037f0c",
          "1d4df18641e2c0e84b384372beb152e1d54965431e631189e83973d2755dae9b",
        ],
        [
          "npc",
          "0e3216a6cc3ba4faac26dd67a479648a712328d793dd6af9a61bc4a0da0fa047",
          "e5537fb87bbed30e420bc2a96286a3a901268a606d770116cbce5c53e2ff90b7",
          "08d577e23ace0a6203d6b2066e935296e87257421ef9031737eb7ea91b2b2e4a",
        ],
        [
          "refresh",
          "2f5065b1b611fc2f5e8e88bace6b722c4fd9721480a5ffe906dd6118f5991148",
          "8da646afb8e8eeeeb2d6f2b55c9c8baca31b23a7e790a46e38ca8a2a757aa8f9",
          "e50349a002576ce19beb611d65acedd9f6465b1f8c991a63df1ea9703434c473",
        ],
        [
          "fallback",
          "c9d67169988f45b8645191d83377734f8085dc1b9446ae40f26c00e194a85dbb",
          "a06c0b9f05e10acefa70b16bbd5d38c6a16a3c0105fc3b7527939b84a1a7b791",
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
          "0785c386e5b535d9b641d18ce8b612051eb88a1996b0ec36178077e63910ea55",
          "d4b6dd8f065b6566cf4829619d19a4bcfbfc02eada36242f93a9f9dfda6fed2c",
          "149c8a988126be7ffa220778d07d6121add2687b18f631d481994a8625c4b730",
        ],
        [
          "foreignStrong",
          "406400e0256df6918e247f78828e9a5a663d2ec423843b4e2f63ffe4cc239947",
          "ed1ee0051c2d34b03c56e2a8ee62a5d5f93b649b21252c4f4d2c8a3e9a98bf16",
          "ab5c7624acee92fa77756c0c4adc80f1663cc410c18363e890f18cdee0fd5bee",
        ],
        [
          "foreignEqual",
          "998bf31faee673d929d039d5d4eb2035e103a35bb049350ca5d6ba631af032bd",
          "17884dd1201602cd16fb4db421d132708212b07e4c3317e5d72ee43f45b3cc93",
          "3565124994b278a26c67814e85ef46383ef1442c27bc17062581da45259ae779",
        ],
        [
          "foreignWeak",
          "6f8ca08ad3f39e37f17af06dffc5d09e36722b56909bdf9cbc5740418a5e4b05",
          "d0c351f7d7a7916d6bedff956e324afe8983a3e990485d1d366afaee9a6b63e2",
          "6282e7538fdb606961e16cc68886f5f07c49e7340c68456375749d74721d99e7",
        ],
        [
          "guard",
          "afcd5201cbbd107e32c2fc31d6d7bbdd0ee433160556b37d437a3b097d5edd11",
          "b971fac982333aae217aecdd56514641aa9764a3e28439351b36e66cfa9e16d2",
          "22349adff5e8e8ea277c844541a94a8ff626311083e83f6c087fa155f499247a",
        ],
        [
          "lethalTick",
          "2df65b4d26b3bc582ff6af94012a609c98904f78ad8d2257cafff0b9aff0dec8",
          "6a1abc475dad19a163b6e4ae6d4e8cff1640e5affdb49f5dbc256c73b00531ba",
          "5140212a89205b65f1cc2b158ce3aa51b75843e234f0680a60b7d50e5f0bf3be",
        ],
        [
          "lethalHit",
          "2698e1588a153f420cf97f91370cdab9de99e01de8f7bd3bac2e45e22716914b",
          "1e772e42a61947cf5e43ebdf26d7b5e54cbc70cac5e2ce56aeb68a4b9ef90326",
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
          "1a5b0e66ee234207a4b8e198b7ad9e59d06bb0631c97b7bd7f7349638ac07935",
          "58fea0924429ddb62bb6502a9c9ad2cfc306dff4591256e101ded368d9b39bdf",
          "8d81a1786c0caedb2a6a303ac96c9f0ecb06fe7cfe6524752599254988153d89",
        ],
        [
          "normal",
          "6298ae99d03e6eaf5294778764d2c9d428049a33f3678f36ccac21563ddb921d",
          "229a2535f3a84589b4097c808946815aedfa1e2d326e4dd7ce13a53d157c8a8e",
          "b5452191ac592d353084c248002ab6b2933d6cead77be2bea0b641a18baf8422",
        ],
        [
          "finisher",
          "953628f865403cd5167642447a22a52d9c3bd2ffe5d4a6a4377886e0ffcfb2dc",
          "d93f6be70fa310b02cc9fa580ea159ecced957676ad9c38c2f6d312a779e219d",
          "1b88ad532b9df1f178ad6a4a881e6a1a943f65b19b3a1dbe69a059c5bc5d2f0b",
        ],
        [
          "normalFinisher",
          "2ee34e6ad5a2a63411de6602c5c04982bd77966f88f8ffe3d854ce18933248f7",
          "cc80225a498eaaa48b5dab095383873cca3d027bd01df451af2a39adafc1e4c4",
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
          "85e9a505846a4e831248645e503d54ee3b980cf1dab187596b4354e26bebc117",
          "13fc37ea7addb566f5584a3c6d8f550d66e885c30e7b749ff68612fa2933ae20",
          "12f434d9987ad0b9fa31f472653d6159b1e1ebb12153be031f3d8bb17f54e7df",
        ],
        [
          "applierDown",
          "b28b8f168a89aa6db6dba31c89db6ede740914128a523e26d333d113990cf158",
          "f82c1497acdb116f0604d85a02a4849cbb35dc692486f69982cf99680a4d31ee",
          "450d71bc8d1726751c4793c86098242dd754dd12afce72a6b9809d4766135c33",
        ],
        [
          "fixed",
          "4a01f9942f81d7ea9a06cd3dd96963588e5ed4ece6844aa66dbc49e8125fc114",
          "d6d78b777f423dae1ebedf741fcf1e78f93346bbcff0255c5e50538da6732ead",
          "61f9806b0f16235a239cef8d86b7b2360c07d6c8a319af2ee28730a1c38db213",
        ],
        [
          "heal",
          "6ffe0c6f7d0dd5cc619e84e50c15951ae89036800869e602b4e548719491cbf4",
          "056821baa9c323eb172d691d2ff17e5353455d6564e0eecc9a759de55500caad",
          "8f7d1ee46ce98171ace7ecd01d6d7c6f102e950755968258be455cb6624005de",
        ],
        [
          "fixedHeal",
          "32eb22142e22385179b746d77949941d18bd767924d38bf249294d971383313f",
          "5506b3875892fb2728255c03e026ccdd555fb9d68a4e188e3c09793f2a112568",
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
        "b3c4a884281d356a1dad1c39c47a063ae121990f7b158e268be92bea233df950",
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
          "51a9663e9d36ded1d8718aa5884ba0ada47b692572a716c8169f40f18ddf5ab4",
          "2f69db23d4a69c07dcc88daeafd0bfb3ccacf8df89068d0078a7105f45ef9c5e",
          "03c8dd00f282337c99fc0c4cf377f5afa794c0a1cce50120436e0d36df8abd0d",
        ],
        [
          "refund",
          "42e3a98043b22e1f1ff69c9997850682f0ff70bccefea3cfcf7e12d88a6842ae",
          "438835793769c1638fc2ba930f0c771f123543ac9c588b4552e29e2acd16cd7c",
          "e113a1acc714470107db777059499c991462d1d914c7ad65de1caf42341e47a7",
        ],
        [
          "longerLock",
          "ea7f2f998defd2d7a2de6f12667420543377a44f2b5cb56ff42df636a958959e",
          "53dbfb29f6270cff221539eba7dec690d945983a0b6b638b0182357bce28a76d",
          "027081b2d5beb88893a8fdb668e68655a09128c564b8abdbd241fd84e838451c",
        ],
        [
          "intercepted",
          "349ba263475eac4cb822621d633649021f3cf85d310683f4a6956492739a44d8",
          "c1b6e7449f46615ebed1dfc3198f19ae57bf9f102ea97125dedf8ab7d2251d06",
          "eb3246d0f7fd036d6ba5080784505142fbd58ce7208d01121f2c8243fe53fccc",
        ],
        [
          "pve",
          "24dc8d7d553cd14a9728455fb218ec5413eb2795b28f43513180d4bbe0577122",
          "3b522735ac363f4433fbab96507bde0e3c12a25e0d0fdc258ebb3bb60211ce29",
          "f6609bd1e1bf57ae66c186c3f96cf3e8d188a6916de68f2f1488627d64ae48e0",
        ],
        [
          "unpoisoned",
          "20c6900b044597326e25e3f1be94921f2eab73e3f6bf5876f257523d747bb467",
          "e2789596fd9a36bb8f86f85501abce3cd5b3b39c25f300d6de59586f8f6aa170",
          "9f76fc6911a55a93454ebb8448881aab4083c44e5e0122fb76d05b96c141c4d6",
        ],
      ]
    `);
  });
});
