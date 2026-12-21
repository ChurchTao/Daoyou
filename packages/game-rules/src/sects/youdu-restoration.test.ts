import { readMemory } from '@daoyou/combat-core/memory';
import { isResting, barriersOf, placeBarrierInstance, statusesOf } from '@daoyou/combat-core/units';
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
          "81faf9532fb7212765e93e8cf2305dc89c8636c0f437e6519ebfd0c4198a1c60",
          "69fa270de76065b9a0af311e6a3aa4f283f16ab6da33073c0fe0825e0eec4937",
          "ba34c730b4d96bef16baad491450804d9163475a70b6ebe5c946aaadb9d47a95",
        ],
        [
          "physical",
          "8e0094b16ec2510a1d223bad7542506902308d60f3bbd3e87c7acfc08db41ad4",
          "76f15f49bcc7d8f86a1eb9e9d88b00fc4d002a87fec16b69241056c8adb08ebb",
          "9d53652e644b3df608aac50a80be79badbea6c7186b2532072472bad5a9f5eba",
        ],
        [
          "npc",
          "0cdd7b3782e6a9c018a931298e2ddda39609fa361fc9e84a69a52a0c3c47cfb6",
          "b591837d3077bea7762db444971b025df57134422f40cda9f6998aa8923acb88",
          "08d577e23ace0a6203d6b2066e935296e87257421ef9031737eb7ea91b2b2e4a",
        ],
        [
          "refresh",
          "30622893864c50c568bdd239d7b1e1012c8054721e63ddc5ae7e4a9220767431",
          "df0d147acfd5ab38cdb86d322cb5e95ad610673ae1cc2c88b0b2d988f33cb192",
          "724f77da218d65565b24dd7f0293492bc24f9d8fc138aa3f0bb7df937e42a8d2",
        ],
        [
          "fallback",
          "832779f44f97ba4298e1964d8a4a524361af7278dc419e8e8465203866cbc305",
          "e69a87bb43e3dcd2ed67c673d1acde83b64e40049127c3efbd631fbb2c8cb96c",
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
      expect(battle.unit('a').attrs.hp).toBe(3800); // 幽影遁不能被无看破的群疗命中。
      expect(battle.unit('a2').attrs.hp).toBeGreaterThan(4000);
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
          "91a95996124b2a569dae43117a9c367bdbc09a557e49d95b0c06f62e72ba8529",
          "3d4026a60c6daf80da1a22f7d1eec807b87ddded552ad191c3133ea64a3429e0",
          "96900bd928fdc3715a8bb59d29ac29206117dc838f39c85d16fbaa1a0ffe538d",
        ],
        [
          "foreignStrong",
          "7e15c4adc30391279c319ab87fe019a2cf86575717f4acfd52d5ec105fffaa83",
          "399dd2310312c972ba89b3cb5c5724af206c37533756927a12874e329451e3b4",
          "249c6df803e800714b0b34e4a78bb21b4655fdf8caa69fa158cb868cca50cb72",
        ],
        [
          "foreignEqual",
          "2c316aa2bcdae2ff7b9bdc6339a70e6b94eeee026cb7478a98af3e173daeecbc",
          "231d090db41c29b97aa58480b6a4c4ca3ecce025ac032010e67598c5273e89bd",
          "36f21f8b4389f5603a498a92e219d9bdd43f3601a2dbee9006125fb2922d1ea2",
        ],
        [
          "foreignWeak",
          "dc4c43a9e5bf8c2c5422635ca11569448395c23c7a2cf5f7b74e2aec16842129",
          "7e8d5145b9843ec80cac737e65f3e97cd006988f5478f0655e17c09c713da738",
          "09a7a8c6f267c21a0573637848d39901507ca6bb6274f7cb93524f0db9caa2c7",
        ],
        [
          "guard",
          "2e223ad0fe0dcaafeeac11e3fffa0e56bbc2c2c5a6580cde621462b4a3419a3d",
          "e9a6e8ec34183426e07810757ca97ae53d45228e4f0389eff782967133a710c3",
          "0d0ff0ae44a423c349df4c6a35649c79907dc1034ecdd1d45ef8d7e01cac3371",
        ],
        [
          "lethalTick",
          "92ec9452116a08df601903f48205f70d60dbe6112da13fc3e67f3b9c8172e3fc",
          "555f8385ca1b53ec4b328330c2497bda76b620fac05207eed5e55f5f1d304b97",
          "5823c552a38238c08400368edc42fb5ec29e2fd47e46316df5783c2a58228aee",
        ],
        [
          "lethalHit",
          "111554b1915890247e732f3a107ea5604e8cd99a123966fc72145d7444a04cfb",
          "07c45fb10ae4402e65d746d263a4d3fc44f30cbd7fc3b753a260cddb29694d93",
          "823ebd1ef71f3d6d7f78095651adb8017bd37449afa1404d20648d2380042cde",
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
          "fbe56fdb32853ce189fee62c44d3822ba5033de5a85bdf49ccdef14fe8c65ea7",
          "c8eb8d39e67dc767cda7a7f38d4fc5cb583a8ab2cd3cd32a3e5cc84d4b22192e",
          "2d6b67bd3f26431fe445a9380d0a42fb857db39422c42d64fa6fb3bbeb6f305b",
        ],
        [
          "normal",
          "7e91cd4247492abbb5db59d49406054e889e185ca3dddf8b7c31917fc94ff936",
          "b2cfff5ea1f1c0ab71d55b741e9d9a488036942dd62145336bcf895af2537864",
          "68c31c8b2a53c4b4d130828d5b16528c4d164523a10814fc023aca29927fb761",
        ],
        [
          "finisher",
          "738713aa37726d0890c6726ba4b3bd352192ab56e7b286c5c71325626ff95d2e",
          "84cebb12571807978662d6f6f346bd6bcb4fed5101182e41a44f192a7eb7e323",
          "9a3f6fce254cc4da23f36f1c4677d0c3cdc2863e2754e740c962a26e62bcb1d3",
        ],
        [
          "normalFinisher",
          "e65df0f4e1d6763a97db1c89c9fe7184c55bf89d40c01200230178f950d6a40a",
          "18232292216cea4bb4fb35b86867f80151f1aa3087fe9d9f9ed316279c1defaa",
          "552f967dcd08d58fd639b3877682e60c801dd1f8ba33ab156137f24c144dea2d",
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
          "343c8a5fb7c51fbdc4254eef8cc39f54061a496f98e02a20d1734affcb16297e",
          "95c62308b3481b7ba8a096c52635c8e0bd9c948d73418bf2e6844fddb2754185",
          "3f7deda92badd33539f7159d06179e7ae041518866ec6d66a44b723c35e58cfc",
        ],
        [
          "applierDown",
          "ef5ea51f51f374f30b4da6e931a08ef79cfb2375eb95b7b365e8354ebe093b13",
          "d8eaa67a9baee355af47d8c30f6592da4fbf35e2e180cc6abb5e420a3d32115d",
          "5853c94a4b3f2fe70eb1cf580457a19af95ee1fad67ba795d69390767029536d",
        ],
        [
          "fixed",
          "bf230ce27523e45b1f020dede4d4e5f5add959975fb54ca790a2d220aec81fa8",
          "3f523653be02d586ce6138a126a152b9ac760aefdf8efa60b7cea58ee622e466",
          "ed504c6c56790e7ede2a30caaa19d8018cc8ffbac72ceab6e1e6dda3dd76a7cc",
        ],
        [
          "heal",
          "d132e0ca14dbc52d6544f68f85a2f0d8fc9e0a7b3d89ea8b15a0d820c45e1e9c",
          "d89dc47425ee8332bced58d95b1fd5e6a66e1825f3bfdf3ef40a6cffde36fe32",
          "7f9142b68612c7b1668b88235a12a83321c5acfdc28aee30b1008476d50af654",
        ],
        [
          "fixedHeal",
          "c1c3a30da8eea09b3cd0d014a180abbcf5aac211647a05136467d9bea05b58cc",
          "0445bb586aeae5f21ca896a81e808f8856ca9ef3d275d418a98a1d3fbda09d0c",
          "04bfbe63c69da357559ffc5764606c653f7862f29fe8c04262507d6188393e16",
        ],
      ]
    `);
  });

  it('幽影遁预检失败不占受术间隔，成功后战局恢复保留间隔', () => {
    const { battle, input } = fixture();
    battle.unit('s').attrs.mp = 69;
    round(battle, { s: cast(Skill.Stealth, 'a') });
    expect(battle.unit('a').targetCooldowns).toBeUndefined();
    battle.unit('s').attrs.mp = 70;
    round(battle, { s: cast(Skill.Stealth, 'a') });
    const restored = restoreBattle(input, battle.snapshot(), battle.log());
    expect(restored.queryCommands('s', 'preselect').skills.find(s => s.skillId === Skill.Stealth))
      .toMatchObject({ targetCooldownRemaining: { a: 3 } });
    expect(restored.unit('a').targetCooldowns?.[Skill.Stealth]).toBe(6);
  });

  it('两名幽都同回合对同一可见队友施法，后手不扣费，仍能给其他队友施法', () => {
    const { battle } = fixture(90, [{ id: 'other', name: '幽都乙', kind: 'player', side: 0,
      skills: [Skill.Stealth], attrs: { hp: 1000, mp: 200, maxMp: 200, speed: 700 } }]);
    battle.applyStatus('other', Status.Insight, 4, 's');
    round(battle, { s: cast(Skill.Stealth, 'a'), other: cast(Skill.Stealth, 'a') });
    expect(battle.unit('other').attrs.mp).toBe(200);
    for (const id of ['s', 'other']) {
      const option = battle.queryCommands(id, 'preselect').skills.find(s => s.skillId === Skill.Stealth)!;
      expect(option.targetCooldownRemaining).toEqual({ a: 3 });
      expect(option.selectableTargetIds).not.toContain('a');
      expect(option.selectableTargetIds).toContain('pet');
    }
    round(battle, { other: cast(Skill.Stealth, 'pet') });
    expect(battle.unit('pet').targetCooldowns?.[Skill.Stealth]).toBe(6);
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
    expect(battle.unit('a').targetCooldowns).toEqual({ [Skill.Stealth]: 5 });
    expect(statusesOf(battle.unit('a')).map(status => status.id)).toEqual([Status.Stealth]);
    expect(effectiveAttrs(battle.unit('a')).physicalDef).toBe(684);
    expect(effectiveAttrs(battle.unit('a')).physicalAtk).toBe(1072);
    expect(battle.queryCommands('t', 'preselect').attackTargetIds).toContain('a');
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
        "263338f2867ca366a1c3d154a80b913e3004985a6bded5b62bd35c1cd30c3e70",
        "191a4774303500593687dca19c7a241cfb27c00348c61800ee6a8bd5b54c90c3",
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
    expect(isResting(battle.unit('s'))).toBe(true);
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
      expect(isResting(battle.unit('s'))).toBe(true);
      expect(battle.unit('s').resources[0].current).toBe(mode === 'refund' ? 20 : 0);
      if (mode === 'transmit') {
        expect(statusesOf(battle.unit('e2')).some(status => status.id === Status.SoulSeal)).toBe(true);
        expect(statusesOf(battle.unit('e3')).some(status => status.id === Status.SoulSeal)).toBe(false);
      }
      if (mode === 'refund') {
        expect(battle.unit('t').flags.downed).toBe(true);
        expect(statusesOf(battle.unit('t')).find(status => status.id === Status.Siphon)).toMatchObject({ sourceId: 's' });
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
          "366374ddc7166dda775e86930e468f5e9e809e1ea2af4fdea6c6b8cf88911b7b",
          "cff8a45855ae1f4319e9b1492d3f3a969a4899e69f40457c31c17022ca9f135e",
          "a0a61e925a7f1f539c9c663e0733d8f70f5691f5c78cc7df2b5135710bf5209c",
        ],
        [
          "refund",
          "179264e9206f2aaefd70e242afd7018bc25d40046376258050fb6a30f039c800",
          "4e68859742f32c7315adb4c1730bf9ceb46a1dd7a7c1922c4a489338e131c9ef",
          "1ac4124c4acd2b4b583720dd15df606220801dedd5051ae9e8f887b29dba75b2",
        ],
        [
          "longerLock",
          "f183175b9e13e5ec613a7ce5fc456913426d71f7f346b9449d89acf34f9fc2b6",
          "3d4caa96bf1b96ac170e0986ae1697c95304d30f1de9daac62498e1bdd0a63c8",
          "93372ddfb8329755038fed9698d5f2b8768b2382bd207605594157c8e3525986",
        ],
        [
          "intercepted",
          "211edc5121e87ea88130e40380e5f4167db8de2585ceb373a431874c9faf7ab0",
          "db262ce01a60eef8cbebaa17df64ae575f6630596e03f676e7d790caf5f7180f",
          "40f0571383ac8eccdc20e60e76001d5aa9123e195ebe7e7d14e591260616c4d5",
        ],
        [
          "pve",
          "e937cbf38f937ef77b5d56eb380a466c29cbb4cf0cfbe8aa469590f743b2b5a8",
          "ebdfbdeefdd8a8f9f2bb394792337b192ab5672f07e3b14aaf28f777ecd28b49",
          "f9c3b3c250ec031300bd7ee26fd893eba1ab943c45733eeadd685c3466fa1305",
        ],
        [
          "unpoisoned",
          "345732135f9d644940ee95ea5ce2e798064990f8c390820c1087b5d6599ecaf4",
          "a2a5581ada9bf2f036b81fc3e49dbc2735e27acac9a55c3df6c7f923b4352f9b",
          "013022e0ad267f298203d7068c362b0905a6a18e2094f6353d101f99c767acd4",
        ],
      ]
    `);
  });
});
