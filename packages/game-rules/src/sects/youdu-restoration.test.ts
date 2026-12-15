import { readMemory } from '@daoyou/combat-core/memory';
import { barriersOf, placeBarrierInstance, statusesOf } from '@daoyou/combat-core/units';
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
      input.ruleset = { ...input.ruleset, formulas: { ...input.ruleset.formulas,
        normalAttackHitChance: () => { throw new Error('裂魂咒两种形态均不应判定闪避'); },
      } };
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
          "f3f43d363a1a0a30e5a664a2c286b662d9e461947a16883cedc1995879ec803e",
          "ce62c672b444f8d649835e18dde83646872f6b02331fbc6816f12f09004915f6",
          "ba34c730b4d96bef16baad491450804d9163475a70b6ebe5c946aaadb9d47a95",
        ],
        [
          "physical",
          "5c385e8697d4011434d296931e7d78800ae80084da650f8d534b94eabab7f448",
          "e4c2506c6e80c1fdff96121120ca461a9cdda9ba5b4c8d6d51bb40f913eecf1e",
          "d747687512cfb4ec3fd892448b41813cf970bc4aa150321a5b92f89c63bdf287",
        ],
        [
          "npc",
          "e0f02712e60036ac492bb38e4f3ab3ebccd129e287b31008e7de3e6e22583f49",
          "6d1ed46a6a15bcac74e2e55957f438ef8e5de5be55599fae83c343539c487d48",
          "08d577e23ace0a6203d6b2066e935296e87257421ef9031737eb7ea91b2b2e4a",
        ],
        [
          "refresh",
          "8a54befbaee3fe87790c2909befabd5874e7246e5e72b53e2ce1ea435ab5e94f",
          "78fd28c3d97b00eaf0ba95a4983326b277b8f633b330df8730eac4c71a1ad6c6",
          "724f77da218d65565b24dd7f0293492bc24f9d8fc138aa3f0bb7df937e42a8d2",
        ],
        [
          "fallback",
          "410fc40aa48177f25bad76738598918d7b554b0ff8cb3d891e52ea6435831c4c",
          "f374afaa6985be1dfb067939b2db3c918546740074d408255bc10319e0010f7c",
          "86e5cb9f4434e1bccd9f66640f4341cd25d125c516966f0c75b3845164bf0ac0",
        ],
      ]
    `);
  });

  it.each([
    [10000, 60, 1362], [10000, -60, 1112], [20000, 60, 1500], [20000, -60, 1500],
  ])('销魂初伤先加法修差点数再封顶，群疗独立计算 H=%i Δ=%i', (hp, diff, hit) => {
    const { battle } = fixture(100);
    Object.assign(battle.unit('s').attrs, { magicAtk: 1000, spellCultivate: Math.max(0, diff), hp: 5000 });
    Object.assign(battle.unit('t').attrs, { hp, maxHp: hp, resistSpellCultivate: Math.max(0, -diff) });
    round(battle, { s: cast(Skill.Wither, 't') });
    expect(battle.unit('t').attrs.hp).toBe(hp - hit - 300);
    expect(battle.unit('s').attrs.hp).toBe(5000 + Math.floor((0.198 * Math.min(1500, hp / 10 + 237) + 374 + (diff > 0 ? 50 : 0)) * 0.85));
  });

  it('销魂按施放前各人血线独立计算，不因多名队友受伤而分灵', () => {
    for (const hp of [2000, 10000]) {
      const { battle } = fixture(100);
      Object.assign(battle.unit('s').attrs, { hp: 5000, spellCultivate: 48, healPower: 300, magicAtk: 1000 });
      Object.assign(battle.unit('t').attrs, { hp: 10000, maxHp: 10000 });
      battle.unit('a').attrs.hp = hp;
      round(battle, { s: cast(Skill.Wither, 't') });
      expect(battle.unit('s').attrs.hp).toBe(5634);
      expect(battle.unit('a').attrs.hp).toBe(hp === 2000 ? 2701 : 10000);
    }
  });

  it('普通盾吸收初伤和魂毒，群疗仍然生效', () => {
    const { battle } = fixture();
    battle.unit('s').attrs.hp = 5000;
    const target = battle.unit('t');
    placeBarrierInstance(target, { id: 'shield', name: '盾', kind: 'test', current: 1000,
      remainingRounds: 3, appliedRound: 1, sourceId: 't' });
    round(battle, { s: cast(Skill.Wither, 't') });
    expect(target.attrs.hp).toBe(4000);
    expect(barriersOf(target)[0]?.current).toBe(1000 - 542 - 180);
    expect(battle.unit('s').attrs.hp).toBe(5341);
  });

  it('群疗使用敌方当前气血快照，灵兽无治疗，魂毒精确扣五次，恢复快照不重置期限', () => {
    const { battle, input } = fixture();
    for (const id of ['s', 'a', 'pet']) battle.unit(id).attrs.hp = 5000;
    round(battle, { s: cast(Skill.Wither, 't') });
    expect(battle.unit('s').attrs.mp).toBe(920);
    expect(battle.unit('s').attrs.hp).toBe(5341);
    expect(battle.unit('a').attrs.hp).toBe(5341);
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
          "62f31cab0d711015bbe705a0b5a586299b7c889b04014fe7a71999d6fa3e44e5",
          "82ec725b77c1fd1f99978fd6be227975aab6827cb4cc019157d0302ec0690f78",
          "7b83c26594d12718385b1a0dae050905deed468299032582bbd4d6c09802adca",
        ],
        [
          "foreignStrong",
          "baaf750ca21181eaa54a506b0fc20a4ca141335b82a0791e97625c6b08da2df8",
          "7e08762485a516911c88396de3bd2d22273c56925a054d7de15c042ce7ee3af7",
          "b47134fe97d6afb31bdc8ff942b3b94c5febed049feae02ad0bb4274d5fca491",
        ],
        [
          "foreignEqual",
          "d16d09dc2a77ff69bf3d0d81515b3e9c1c8c21ded41f9b3f896bfde05e0cdaa4",
          "60a6c14e6c6c56861c989f2c54f2e322395c1afce1a67a8c52ac06e12fb68bef",
          "5467418ca66e1afa21195a8949206381a544a832ed910596cef29bffb1ace524",
        ],
        [
          "foreignWeak",
          "5243c2995b297f57e2027677942f0c96a523619f45f2d29e8968826ec94f894c",
          "3088df659d2287843a596cb2d9c5d71df5a184aa26a5c89595d8dcc8552d903d",
          "35f7f355ffa7af1bce2060e172444db607e9e09c9e9addf8cfc78bb2d90ebba4",
        ],
        [
          "guard",
          "8e5667c2476de7586c98951d4d479be7c2dd9bb93f15196d2e2edd45022b1229",
          "7d4b751b8c6c247fd3032fbb9f6531510e8c2bd2c7bb647fd1621f877757e562",
          "61b439f06821f01b677ec93415be9c55120dcc24d2bebda84861ecf57810e86c",
        ],
        [
          "lethalTick",
          "8806d4d05854052f96adc3cbfe072c5085ccb25b768e0575a0806b671788469d",
          "9e0b562131dca0b912e1e0fdf09b4ec89e960b82232004c0c8e4dc718792f530",
          "e01231614ab6ecf9d62d5d45b79e17204f2d1383e3d5129e57afd19d9d5c1865",
        ],
        [
          "lethalHit",
          "017cce54ae01747828377ec1938016496f3722650873f645b1cd47d78cdf48d2",
          "fe4a4b2437f46823a88e4ca1702c585c895e5398f9dc2a041814438b7ff3b484",
          "3e89aa4f4ef3fd57f83f595b1ebf0c2a592086a4ccc4d3a52200a3521e507214",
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
          "066078eea87f72a5b08819b31188d30ece09d3e6bdc5c6aada16492de0856f9e",
          "a5ad97397ef5b8d592ee6a85f513608d01e6aac6bccb922396aa3874a476cc4f",
          "cd607341ee63b4414c0a344636bf630a50743f3d155e307f86d1946a210106a7",
        ],
        [
          "normal",
          "30272a6489fa9d20a125a2b757ce7be8bb9774ac9d7fc81b881c5e88d6794957",
          "a2a6f25940a9c7f82109f65c842b9087e8be54a16abfeb5bda97279fb3c6ba7c",
          "0fd656fa21439233a0560fd89591e947e9058f01685ee721658271b02555b09e",
        ],
        [
          "finisher",
          "afd632144cdd2431587d5f57f82085083ba5e95d96dafaa61853a7993683ad74",
          "10791a70db55a6608357da7e2f93b9c5d5fca926da7c506119692dffb6325e62",
          "6c2b1069ddceb893ca488b4a028107e88931792136d770100f57710234a262ae",
        ],
        [
          "normalFinisher",
          "7d7d115b964c1983983273d71af4c8579a767ff8d971e155423614dd5be681a5",
          "fccf53388857704e61af6b746f4e176a1c1bca8268c14f3a44c229eae44a9b1f",
          "64aa6fa5127b870ef0029f6272443cc8bfef7243d6e6b791eec17a5e7d7d4292",
        ],
      ]
    `);
  });

  it('同种子保留魂毒、隐匿、禁锢和施术者退场时的结果修正', () => {
    const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
    const fixed: SkillDef = { id: 'test.fixed', name: '定额攻击', tags: ['spell'], targeting: { side: 'enemy' },
      effects: [{ type: 'strike', kind: 'fixed', power: 1000 }] };
    const heal = (fixedBase: boolean): SkillDef => ({ id: 'test.heal', name: '回复', tags: ['support'], targeting: { side: 'self' },
      effects: [{ type: 'heal', power: 1000, fixedBase }] });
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
          "ee70529290013a0799462d7fc284799c1bb76fc32089f1694ede5583da1acb39",
          "36d3c2bd7bf30ee7ed792d4710c0fb6348c451d65f7397ab7972dafe17a334e2",
          "eec9e6eafae19daf43b5abdc9aabf513a72d251208ae1f52a801d5fe0667d95d",
        ],
        [
          "applierDown",
          "66f85198ea854feda76473f2ece0ad32ee326408b12dadfde5dc7d82548b6369",
          "faed60be719da5e2dcc802e6f1d27038a61ee8cd2db77e70f81666e760eac010",
          "8051775a3d295c2293ee5944dda19eb15bd25867636851b5168bdc3127003985",
        ],
        [
          "fixed",
          "e0f5dad28e8cb84ecd88e612d96db764f2cfb93af1752cd05834dbe5f3e8fdb8",
          "fa302f7357671c7fb17113e6857d78ba933ec38bd36df9b52aa1445ebdc98767",
          "801aeb6a99c0460dc8d03bd649d680c72b0523861cca6162a7af0796657f9c41",
        ],
        [
          "heal",
          "58e740e6c9a624badbc4584470db1f99d5fb2c90ece7360abc9fff47338fe097",
          "d5f8076a9fdd4521737d6cfc1be64226cd67636856080626ca6902c7b1efb08f",
          "a955a7f5001d7eb939256ea9c42970fce88b8be16d85ff568e0dfc5be9e15306",
        ],
        [
          "fixedHeal",
          "48003f935c16045d3a56c85db9e08254f3dbd24867035d4ab77ded443806c1a4",
          "1a65cf1cca10f33edac1bb4602d917e9a56c77a740955b92621200a88a846aa3",
          "e962dd83e09384185609ec7d9a560feb0e65d7880e289e9efbce60483df08fb5",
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
        "1a38ce54b62d24454a085a788064d9f5ef1f7a70720bf4484282c4acce3daa12",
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
          "dec7ca3aa5fa4f41f395c5c0eb0cb6e845bf5eed10a7b746fbff007ac89efec2",
          "8c8c7599e49e7f75e46f9eb371e27c18a59e3d00526321a396a9d20b8b750359",
          "ec4c71dcb68e0d6e883e40f1f6ecdc68bcb0ac6018ccc43ff9b412776ab45db4",
        ],
        [
          "refund",
          "c1b64ecc43ba2a1880f3646670a24cb6b0dca1d6aa700b0fd1d8c59f50dbfded",
          "d0ef25e387a0aa10f478e590bfa7d7ed6c446aec9ef00bab1bd3d76b25a0a911",
          "d1c0a0d79b38ffe75ae11436c33e764f8d5e8b5399da35076cc69359573dddbb",
        ],
        [
          "longerLock",
          "9db8498908cc3c9ace30ecd240249e53cbd5323cc0377bf7e74af20bdd1ab65d",
          "4855c3a9eff787f1486fc23e884eee2718aaab6388b68df3307b9988a821d780",
          "3ce20f86d68ef69bd51ec79c7c3b9449984194367ab1aa01c5f00055da6c385f",
        ],
        [
          "intercepted",
          "9367cc9d3929fe135e4f788e60697fe1c58f5036fb422980b1de78b0a4bf53c2",
          "c32f313bf94d2865b7298e7a1a197f985d9a5a644c024290fa602510ced91197",
          "df93157304a5eeae9ae436990fdb45acd93140d972f25686065f2d48c69167a4",
        ],
        [
          "pve",
          "5b59286dcd52a9a623b682accbe93e5e235e4ea00f20dc0784a856c2c6efdff1",
          "128dd1e027848cccccd422582db574810f82c15e384dbcf71294ea72711b1d83",
          "7eba7e59960c41beea89337628f58ec4e230ad51c583dcf8a358fb22ebf1d2fc",
        ],
        [
          "unpoisoned",
          "6aa7fdfa9933250dd00162a3b7d53a23ca599453832aade9fc4059c477fb19f8",
          "1ac015d23e58c4a2ada55f973ef461f89f8bc41c1b26698bded754ee4e9f8d6d",
          "aa27c668bf7c233da06059aee28ccf05f816c23b44f29ae82ace3cd31f76d280",
        ],
      ]
    `);
  });
});
