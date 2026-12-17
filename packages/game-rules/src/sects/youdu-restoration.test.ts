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
          "915b0b55537e47ce26cbfcb69f32cdb0aff2db0bbe4a7662c1b252411f8a40e4",
          "e26ddb34cb43e8e7762a7949ab86a318adfe1d1ef79312b0b1e1f47c9a03a3b2",
          "ba34c730b4d96bef16baad491450804d9163475a70b6ebe5c946aaadb9d47a95",
        ],
        [
          "physical",
          "00f56421e2f05afcaa9c7c6a09ad8d3c481e0bc15a785f8a611078207d0c3ac7",
          "c73bcfafee306da2160d9a81b0f5740916c5e5e0b9906c8a95163314a5b98045",
          "9d53652e644b3df608aac50a80be79badbea6c7186b2532072472bad5a9f5eba",
        ],
        [
          "npc",
          "8b20d14808cf4ed0ce68e43400d5521043cddf24623711e93c635c6cdc0b9abe",
          "c19042859ef2120f0c144414f62c0f94d5e4e6e55990f9d88b2ba9967a203568",
          "08d577e23ace0a6203d6b2066e935296e87257421ef9031737eb7ea91b2b2e4a",
        ],
        [
          "refresh",
          "853e384bfa158529338eb0eecbb2ac85202cb13074cd2db4760f495ed5b987ce",
          "ed08f3bac2e3405fab5ec5fa64c518d4d319bae91d0fdc9ad9dd5d5f2dc55ed0",
          "724f77da218d65565b24dd7f0293492bc24f9d8fc138aa3f0bb7df937e42a8d2",
        ],
        [
          "fallback",
          "b3c1b6cc93dea1da6a91c58a915078dc2ecde6139eb66e3cced227d13bf40d2d",
          "6c3a57419fd63f080ddf67a2e66e4cafe9a7c4ba000d6edec4bcf16db78e6ffb",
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
          "cdeba6a3bf4229e9232130261066b877343db4fa84d2f1feaa1701941e9dc88f",
          "f803551e5f114b6873568a366158e6512173e04e9570ad9d1f5d5bb710108a06",
          "3e44f15799dffaea31c02ab253f799769578d0556e188d84879cc4fe48dd29dc",
        ],
        [
          "foreignStrong",
          "a15f8759cecbdbdc6ebb568326ce665e54faf0e5fc33d1dc3be8b2b84622533e",
          "f5570bc2d3b5164a02ae3de84763eeacd158a7b48ca2ca1977f2e1eda9885921",
          "bc4a3cf5962fd1d24dfbe9a6f86dc70ebfb5ffae049a996d0994b6a80b8d4ef4",
        ],
        [
          "foreignEqual",
          "0cb7499d9333428db95092172009fa94f78f7c2e8b69c19ad793a254ff5944a1",
          "cbbc5e4e839f6fc2f229754b904567cd422adf0ec7179a98485ae2a1450a8341",
          "0b25c3c26e73577806941bd14b74cb55d33e48fbdfdc2f3d46a9e346f6d9c6c4",
        ],
        [
          "foreignWeak",
          "5f7a0bc1d8569f3b4c649b51f15816cc295b6076da2c0c8e8bdd607ffe4dfb1b",
          "0a1c11b492b6af2d2f1ae1357ceddb402200029f750e9a4fe7201760130baf0b",
          "1121ef108b5cdc4c94cf43055b9cf365d3ec1c0c3ace8f8466bec7933ee6bf16",
        ],
        [
          "guard",
          "342a0ee691f58ba05fe8cdc35127a292def08b15bfb6dddd4513c1fc5d43434f",
          "2573d78cfcc70867e97110906b9e77363c3eb57a6d696f74f427e54a1462a218",
          "bb3db9c9fadc10e0ab7fe3c22c31ef98d5eefea54d4fe1d6dfe7fd23961bdad7",
        ],
        [
          "lethalTick",
          "12416aeaa589c38d69cebd1f2051721689c6b1d31881f901b81aff6280c7e1fd",
          "e68a8871f4f984798505ccfc7df228739cf9c2837afcaf64a4dbaae8d30497e1",
          "440607d57d27485047608a24b45f17590b2d66b04a7374cd6f4c15b92fe246d4",
        ],
        [
          "lethalHit",
          "90ac05e3ee6a30dc0c75ed757996bad2bb3f068b9babdcf443b393caefbd0d4a",
          "0ea5d7daee7c740c7a3d74d7a24e6db11a0e48eb4b3f68975f821af70e4510b3",
          "181cefc9ee785b345d3ebd9294bf566890d717bac5f93ab3c3cdc6c777a69558",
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
          "db5829a4a0b0ca0fd2e6ace07906110025347aaea1d4a6c865766fc1793418ac",
          "358a5f9a59f81eb4dd9f15406ab8012daaf9195deb6163f6d317eeb3de67bea9",
          "fd963b6959da965082f43d896e57f4af25e70466bed932c7e63e816852544a20",
        ],
        [
          "normal",
          "211d2f71913cc6672686400e6365eff7cf229b934a0885e7eb970f6eefeb540f",
          "cfa2d566e09f2a60205f603e222c47b8d211670f16f201c78e90d8143540e510",
          "3ea59a05a8f30eef2b131cb1c052f9abf4dbe9eb355633074090458a8d62bff0",
        ],
        [
          "finisher",
          "a887c0d05058fc0e4bf63421b568858e2bbb6fbc25de5b8375441f6bdcacf8d1",
          "408f045f57f50fab281b1102086ada847dee04207b6e87227897edfd30e9dfe4",
          "d84748c09dad281f2994086008fed7ea10e1210989e3ca3bd2df272afe1e2148",
        ],
        [
          "normalFinisher",
          "5bcd560c6ab3673b0f2c8d978e2fbbd991b36999194f6b344aa26e50f09bb569",
          "5e337f77cebfc437f9752ce9ccaaae53d68cc85c49d7bb1a4bdc4ec03a2e13d0",
          "751fca4e5a93c56546745dda1cc81bf65c988895bfdbcf90ffa33077e4a77f96",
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
          "c5b4e81fb2adb69c41e3b0a6a0efe94f1040296976bd6c1fae403277756f4289",
          "2b1f34ffa7bb8fa79686ce8ff9592eae40bc4adfe43a2c049203e6cfd1ee48c6",
          "7ee0db7f7bf2976406d22e062bd208bc6bf8ed8e564357da47e9c4e32e808ee2",
        ],
        [
          "applierDown",
          "932f219f2068526107db9c3baebf837749b836d09882ad62c1054f8bf62acafb",
          "8b35543c177ae4b2144f24f619f99e1bf9af424fe16b5ca81b8a3e04e904d7a2",
          "26a1bb3f208bb067e77563b6f578366f8d3bc256e64dc1b2c5f7b2757d0b5106",
        ],
        [
          "fixed",
          "13b26520cedfe10e539d61eba4a5f47970fd3f32faa8a918dd7c0d64f566ec14",
          "c90b3931098f2de9cef0a56ca955c5679c0b80cf7ecaaa308c18cdfbaf51ea0a",
          "dd35de0e56e322389f16cd44f20ea357b03355c7dc632aac253b8c16f32d8d7d",
        ],
        [
          "heal",
          "f0ac3f683f90cdb165bb7efbe1bda44e910599397e599a77fc37b7951c96f539",
          "b90537568e5ec3070b2b55342fbdd10392f06a14fd5e0c97b5c14f10fb5b7070",
          "779235b5f7d3a4dd83519cca56e144eff5f6dea8ddd144fa9aae2c6a5bcad46b",
        ],
        [
          "fixedHeal",
          "e7c21456832f7967f555ebb7ee4e67350f08a56fcc601f7347b81d543b221758",
          "7f01264fd6197e5ede7e932213b23bfa998a74c1fd24755d7362961e79deab00",
          "a38819ac0fbb998674a76eb134bb319c7735eea3f33dd4bfeb80f46248f72089",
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
        "ac09baca8904a42374cd281787671a96e062ca7dcdfdd92ae9ffa791fa48a555",
        "ea00adaa47f240b39fe7ae426f6a646e852efe0ae00e97a68df7874f9a96ef9e",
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
          "f2a2790a3c382427a4c09994a466eea569de99414924f092991fb8dabfffee81",
          "5b6067a92c0ffdbe885ba226fd28b80898599b22bc3b338f3164ef1711bb8529",
          "e11e7b8eaaa2ef3e95a6afa062c1ed96faf4fb033f4236bc7cc54cb51d4aa370",
        ],
        [
          "refund",
          "95bf14fce54de2ca8ea272748109c2701321803bc07c89b7f727fe443a02bec8",
          "181b5055aa4b5b84604c52c5daa149827f41a8108af2dc91894bd35363504d8d",
          "e50d3c14df3cfe0d23349f0cb79bf08761a368ed23b754b25255f3dd45d5e01d",
        ],
        [
          "longerLock",
          "33a9a15af9f8ca4c35a4ec59d7bbb84e0a66a1580bc89d22238a8f3f94f3a1ef",
          "ba5ad2747255ca5be20f3d6bd6ac514ed013c956d3b9f23b9f0afa771e026cc7",
          "14e4c35781f3f396e606e6cfeea82ad24a7549b2fe1bf97e0b24f61718616d8e",
        ],
        [
          "intercepted",
          "94a935ebcd4b89232a1df64d0d2ef16ef24f4b937f39bc11520fc53345bb79cd",
          "b7d28cf5fc432c5a1357cdc5439f9a521200644bc98ffcb303278471e5059b00",
          "3a17ccc93b76a9818abb53be68b395487e3789e9a68907128fa7634daa3aadb2",
        ],
        [
          "pve",
          "c49505c56d1500c07106bf0a119b05c8fd1981a4545a9b69b0d3d2c1e1708e2d",
          "6a5f901d7b9124369f998d7d57fb03394cc7eadf9f46bfadf1cf78d453e76578",
          "79ead796569f7fe97b1c60e8c7c6f16bd4d3e6caad3b0d7f06e8a548e0148d30",
        ],
        [
          "unpoisoned",
          "1c7612e3c0bb9008b0dedabe2795c3692b8b40c81080ecbf4056ed2cd2ef776c",
          "14ac1ee0a9ea40deca54bc20e473998b519ea768bcbe59fc9e2479ef50b6b246",
          "6bee02948b0187cec057497ce492fecf30a8ed6e1a52bbdfc853db3440b7f14e",
        ],
      ]
    `);
  });
});
