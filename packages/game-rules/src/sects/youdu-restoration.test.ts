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
  targeting: { side: 'enemy' }, effects: [{ type: 'fixedHit', power: 20_000 }] };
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
          "dea33f6ebf91229004d88894c0fb969fae36fbef65cf40cbb39a5635098b1a79",
          "8462a891989715c8065b84884380f788efc81c95f052caa70c0d5ef9bed775fb",
          "bd9fbac0a96d9835c4ec4305bde74beaf806fa8517f92862ecdaf315f7fdcdaa",
        ],
        [
          "physical",
          "98ddb4341f9ec2313f8d7031d4de4d491023deadf5b42fcc8feabaf5daed40cc",
          "f8df122c8c3ca3d54d4d802cd1d8ff070356a6e0d28b9b225f8f1953c17075a7",
          "1d4df18641e2c0e84b384372beb152e1d54965431e631189e83973d2755dae9b",
        ],
        [
          "npc",
          "850153282220c4d0c101980ac2b2ec1419445889f75e3771b28fa67f3010dc07",
          "9afe3abfab186d9009aaee8b237f9e23a2991d87967c47e9feb1e66e53221fce",
          "08d577e23ace0a6203d6b2066e935296e87257421ef9031737eb7ea91b2b2e4a",
        ],
        [
          "refresh",
          "09985fb650690780cd776865501c282efddf5bb8996b6c437402c6b91add20f5",
          "151a506e99eea2a5ec2af46ad3f1287bf760c9778252f17f12381ed17c7753a1",
          "e50349a002576ce19beb611d65acedd9f6465b1f8c991a63df1ea9703434c473",
        ],
        [
          "fallback",
          "c5e0d6c346a9e0b9126a0e05af4ce8608f962872d4f13a7acea9ff8789222110",
          "a2e4e789aff598bda075d389b76ae6b3ee5c6ee4a562cf9672a2a52439e563f4",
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
          "2542cb5c1c209c7649a0f778e184e81b855784384eb8aadc56641852a17c5d66",
          "1aee627b93a0e9396e620aed9a9ba1f28bb1396db6b9f5ca076d44a62344c071",
          "149c8a988126be7ffa220778d07d6121add2687b18f631d481994a8625c4b730",
        ],
        [
          "foreignStrong",
          "fa11057ed605da7f668f0589d94f255dd90321c6c3d2e4eca2d87c31720de606",
          "63fc9f1674ffd52e75c61e4ad847b840abf2160a941578a29e245ebe4f33f6d4",
          "ab5c7624acee92fa77756c0c4adc80f1663cc410c18363e890f18cdee0fd5bee",
        ],
        [
          "foreignEqual",
          "982fb3d7c87c21bbba51ae2062ac60a6532749e5dba9c8a4d9c5ce6e6a20d40b",
          "14a1ca01cadb2a37f540c4db79094332bd3ff31b6bcd5d55c7f2a8035c4889cd",
          "3565124994b278a26c67814e85ef46383ef1442c27bc17062581da45259ae779",
        ],
        [
          "foreignWeak",
          "e5906b21765c80bedbf2b19277a6c03a67d2680ced75c29b1566175acdfce626",
          "42fe79cd2d7ec70bc75b9a096f184a97be6d75ddd840f15e63408ef9824fcb22",
          "6282e7538fdb606961e16cc68886f5f07c49e7340c68456375749d74721d99e7",
        ],
        [
          "guard",
          "d6ddc9c6632d36091bf9226ce3c09424909100e04ee3e0e1b32c91c946e642ea",
          "e10037d5d458c1bdaa2608c1800a0794ad0eba171745a400000b8a57c10ded5d",
          "22349adff5e8e8ea277c844541a94a8ff626311083e83f6c087fa155f499247a",
        ],
        [
          "lethalTick",
          "30ae9e2a861f8c9db7dde7e09909433e3b08990fedbd0fbd1341743e89ebb0bd",
          "772ea180dab82286d475285784c51ee8631d78ac454debb7557540eadd97d5b7",
          "5140212a89205b65f1cc2b158ce3aa51b75843e234f0680a60b7d50e5f0bf3be",
        ],
        [
          "lethalHit",
          "bbf5a279da2ec69da2b91811bba0307297422c0b7c9a9eb6231a32bbcfd79477",
          "b556c3e1d12b76b655aa95741a6c4d738888bdaad63f86e01565affb88da7897",
          "5f735dbac420c02232c9ff1dabce1478a1fa58f8b7c65335a27d84228ab1ea29",
        ],
      ]
    `);
  });

  it('同种子保留睚眦首次符合命中的判定和断魄每轮一次追伤', () => {
    const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
    const sweep: SkillDef = { id: 'test.sweep', name: '连击', tags: ['physical'], targeting: { side: 'enemy', mode: 'all' },
      effects: [{ type: 'physicalHit', hits: 2 }] };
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
          "7320aeaed71ca16157eb9645e13479cce0f4baf03319f68f589fb7b2868e9349",
          "0febedb58fcc9ac2f258f474e5118e3b839c95f467c85b6e602fc101ad7d2654",
          "8d81a1786c0caedb2a6a303ac96c9f0ecb06fe7cfe6524752599254988153d89",
        ],
        [
          "normal",
          "58d00b2d71844871efd8a4a5f4e782520ea2e3208eaadcb6b0133c745707767f",
          "a9fdd3d3e58e25aa9d52801f46d5fbf7e9136b9b9f12ef39d167109d2844ce27",
          "b5452191ac592d353084c248002ab6b2933d6cead77be2bea0b641a18baf8422",
        ],
        [
          "finisher",
          "8c4ce9c5d88110275545707f5866a6d15cd075a0a2288062ae109b536fa35ff9",
          "4e8bf24e7749ae09a13c4149b444dcde72ca8e2f6bf9f7c839d936df0ba57a80",
          "1b88ad532b9df1f178ad6a4a881e6a1a943f65b19b3a1dbe69a059c5bc5d2f0b",
        ],
        [
          "normalFinisher",
          "0a999d8fbd6efe2b62ef2b1012e117c476556594a4fdfdf158c42462e7f9f9a6",
          "f309ad35d4e9996062434f336359aa5a3f6d41ffa9156f355d9963d64c882f53",
          "f47cc2683f59505fc1b7e1c03f92ce2db0885a85d388b0b1aa36c74d59cedc42",
        ],
      ]
    `);
  });

  it('同种子保留魂毒、隐匿、禁锢和施术者退场时的结果修正', () => {
    const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
    const fixed: SkillDef = { id: 'test.fixed', name: '定额攻击', tags: ['spell'], targeting: { side: 'enemy' },
      effects: [{ type: 'fixedHit', power: 1000 }] };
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
          "b9ab5955e966f77a040f3ea75770ece926f19b248c11a4707fd0b38ca04dc1a3",
          "1f0b4e5286c21881ec8ba2eab362ea5353594b21989348ee3470f6a5e2c88f09",
          "12f434d9987ad0b9fa31f472653d6159b1e1ebb12153be031f3d8bb17f54e7df",
        ],
        [
          "applierDown",
          "6a080b03f867a031159f1af421368b5a4645528807bbe1744479fc88be76bbdf",
          "99b5abd9ad12a29c31b5ac7b72cab27347e9cb9c679cdebb0b24c3265d0abfd6",
          "450d71bc8d1726751c4793c86098242dd754dd12afce72a6b9809d4766135c33",
        ],
        [
          "fixed",
          "08045ab46d9eb0b69041d3b224d09e3e5555b68d869f1becc80dfd3004019940",
          "dba5a6cd3fb63246be7efd7121436aa5ae6ffeafacf37552dfcef0eef7391e0d",
          "61f9806b0f16235a239cef8d86b7b2360c07d6c8a319af2ee28730a1c38db213",
        ],
        [
          "heal",
          "6ebfe242693751908c242f849c134b3fd287d31aaf1039f3e7d91db4d5f28904",
          "7cab02de6edae5ab2fad46f3ab75edfc5a1ea832ddf8bff079662579672a33f8",
          "8f7d1ee46ce98171ace7ecd01d6d7c6f102e950755968258be455cb6624005de",
        ],
        [
          "fixedHeal",
          "bc629609488b58b715fc90a4adc49e4a6dab20fb741a95cdd5df8ee0431ad309",
          "937acaf3c316c8439194c2af5d1ca05d117d178768195c32c7d4a5ca53536b98",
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
        "1e35bd1a48cbfcfb9c52f8c37dbef70bfc1a87fea49818721af10242255550f9",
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
          "54c355c9e30fcab6acdc61779f37eb5bb3cba30596c85a39cf6ea46ee4428944",
          "2773b7c0b88f9fc9fcf618ee31dec9b7b0076e9457c1965d886d356864d75f4b",
          "03c8dd00f282337c99fc0c4cf377f5afa794c0a1cce50120436e0d36df8abd0d",
        ],
        [
          "refund",
          "20d36a8d25fa55310bd8bb10ff7793fbbe9d8ed1d570764b3861ec3bcbe6bef0",
          "3767318130f5d0d1ee23398af63b88f33e37d7f5655ca9babbf5eef34bd67a43",
          "e113a1acc714470107db777059499c991462d1d914c7ad65de1caf42341e47a7",
        ],
        [
          "longerLock",
          "d04b4087a5cc597d5da833a3f94c13d856a9d77bfc5bf043a3f5026274d08ea7",
          "f7f278a8dce2574e5c8d4c8e1371944d3c01a3a008a92d5941a72e30c051bbcf",
          "027081b2d5beb88893a8fdb668e68655a09128c564b8abdbd241fd84e838451c",
        ],
        [
          "intercepted",
          "27361330fe543928a972850d9cfccf6b4bd7ac5591461a9c68d28515d92bae64",
          "ba3bf214e4873430ec1aa43395d53f99484dbc80f11fb2bc315eb4e460afc782",
          "eb3246d0f7fd036d6ba5080784505142fbd58ce7208d01121f2c8243fe53fccc",
        ],
        [
          "pve",
          "f13adf2fbc27bb75021f1fbced5e42cf7ca4f33a3c582f509dd32472c27f79f6",
          "828dddcd7c3967b40743ba4bed7e95a5974d072a5962d76fec71deeb72b5cad9",
          "f6609bd1e1bf57ae66c186c3f96cf3e8d188a6916de68f2f1488627d64ae48e0",
        ],
        [
          "unpoisoned",
          "979a9cf413eb05c6d23ed7d47a427d51704bb5dde91e462bd046f0e138dbaf5c",
          "60bd2f6ed187ae1ca022118d30cf5c4bebecd87999e4317c6bd5ee861421790f",
          "9f76fc6911a55a93454ebb8448881aab4083c44e5e0122fb76d05b96c141c4d6",
        ],
      ]
    `);
  });
});
