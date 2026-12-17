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
          "bf1a7141db8d8d86bcbe88e4dfcf3434ee42202711314d36443abe52a6fa7404",
          "3cb93620b66fe510e7b17d2f1e17941343d777145d8f595efa0d87d921289948",
          "ba34c730b4d96bef16baad491450804d9163475a70b6ebe5c946aaadb9d47a95",
        ],
        [
          "physical",
          "e1959bb911e1884d13373653c58c738d6d3a10d6089d8710bde1d9e94d6e7b93",
          "b286f8cd2a253dbeaacbcfa23b4f33afa6a5c2c71f53129254b49273b3edbf7b",
          "9d53652e644b3df608aac50a80be79badbea6c7186b2532072472bad5a9f5eba",
        ],
        [
          "npc",
          "16d8da88017f9c3eb7b7a51bf39ab3cc025795d3c61ba7de4cdab7c2f34c994e",
          "7a4f0d070d4ce86c34fc09482df952cec5d6343ef21702546abd414d95f88029",
          "08d577e23ace0a6203d6b2066e935296e87257421ef9031737eb7ea91b2b2e4a",
        ],
        [
          "refresh",
          "6832643c55590390e83f624946d8c146a0463a4f955478ba9c568b3ee6a5f46a",
          "9096324b164a5c9dcae9e0c92f7dbbdd18b320048b05c72d18868ea918c7bfee",
          "724f77da218d65565b24dd7f0293492bc24f9d8fc138aa3f0bb7df937e42a8d2",
        ],
        [
          "fallback",
          "ed296bd86e3273c9ea6815ae0d7fe8ef969c60a6b92752b6e18ba140426faa63",
          "1fa685b434a38a9359be37125f2089ca1c1b899f5b970db87d045f0a233e3cfc",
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
          "9fc833f5057034aaf27e1ffa265340f8bbf04a540b84e91c6a06a26449c41363",
          "36d3535b02ee2a3fc01d2d56c9809b35900f239acdd9587feb5b7addf9edd295",
          "3e44f15799dffaea31c02ab253f799769578d0556e188d84879cc4fe48dd29dc",
        ],
        [
          "foreignStrong",
          "b9f6e00785e5824e2c53a85021c9f1ddbf369aba22f6d59d22deb8059bcf06fe",
          "bd1b4ca6249fbc91772431c0bed6e6a225bab8d9891126883cedda87625de6da",
          "bc4a3cf5962fd1d24dfbe9a6f86dc70ebfb5ffae049a996d0994b6a80b8d4ef4",
        ],
        [
          "foreignEqual",
          "0433d6fb57e12fb1ed4b9014593c18fecbf8ba81d2af3abd3e51d5a887b62070",
          "0622bf3b80889bd1f8c7d35eb290df3709576d5df6450e9c431d003847b37454",
          "0b25c3c26e73577806941bd14b74cb55d33e48fbdfdc2f3d46a9e346f6d9c6c4",
        ],
        [
          "foreignWeak",
          "a58c3ed55ea9d3f729eadc396d69284ef6ef35b4c62cce58df50b0df7394d052",
          "99c04164c3d276e6458909eba73924b7d66312bb4ea6a5259457e7e8de44e471",
          "1121ef108b5cdc4c94cf43055b9cf365d3ec1c0c3ace8f8466bec7933ee6bf16",
        ],
        [
          "guard",
          "da0f61df0ba33117ac122751a4fc75e1cb48d23b44d356013c002e754c62bdea",
          "dfd73f299f5c5cc75cb8f65881d4fca22e041f98bbc10672d01b17870caa7fd9",
          "bb3db9c9fadc10e0ab7fe3c22c31ef98d5eefea54d4fe1d6dfe7fd23961bdad7",
        ],
        [
          "lethalTick",
          "931aba65906f17e1e15bbc1f02837d212c6805689f0ba01742b7c969d09da85b",
          "21ef90e070b5b4c0c20a7de1a2a4933df99c82d241b514d57e65581185f69d88",
          "440607d57d27485047608a24b45f17590b2d66b04a7374cd6f4c15b92fe246d4",
        ],
        [
          "lethalHit",
          "883a56fa28d7c3b316ad53175d01c5da5891e1538ccb8cdd9d32c1bc5cab9d16",
          "8ce07809572adac5afde475ff9a4702af13c88fb7c83b232529f4f527f23068d",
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
          "77436f6f4ddaf39cabe7c2c99b69f4e9e38ead375957e7c5d1aec3d176c4989b",
          "41b994d0e5fd433a89b8b3015d97325342abc7b58db82549f93dcd105c78cc5a",
          "fd963b6959da965082f43d896e57f4af25e70466bed932c7e63e816852544a20",
        ],
        [
          "normal",
          "963626d44fcb1ee5337c3f63d10aa952f2cc2e0e5f2065350a3edfc8afaf90e9",
          "f8b290e086eca4cbced50aa065e67a55bdd46ad750f5fae151def1ef6dcddab0",
          "3ea59a05a8f30eef2b131cb1c052f9abf4dbe9eb355633074090458a8d62bff0",
        ],
        [
          "finisher",
          "7747d7d90148bbe2ac3a7e9d73fae0cbc322c2c55c206c22194ce8f0f59bdb26",
          "a55f9c33de1948ad022c67fd828b9afc81a2ef9deb0bdca49e8379bc3f714a09",
          "d84748c09dad281f2994086008fed7ea10e1210989e3ca3bd2df272afe1e2148",
        ],
        [
          "normalFinisher",
          "99e1501deb395c01179db4ef0a01ad98793faf93d59065b61d540d34d3951e56",
          "e2e53a609347e4e2034e90b5c8d78a62cf043388271c2e5f842cd5a76cd9c1d6",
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
          "47c6baef117d681b3f6e19e59db8967d3e548169955540ccf1974c5affa63438",
          "9602ae595792c710284fd15fd7a372886474ca900927679f496aa392d11e0626",
          "7ee0db7f7bf2976406d22e062bd208bc6bf8ed8e564357da47e9c4e32e808ee2",
        ],
        [
          "applierDown",
          "8b0ba57a818aea0a0f825778524a0edaae0857e021ac7447ed974ee92433d9a7",
          "6d4bff87ccf00a554e945db11fc9f8c129a48f63cc7e48727003ba509be9646c",
          "26a1bb3f208bb067e77563b6f578366f8d3bc256e64dc1b2c5f7b2757d0b5106",
        ],
        [
          "fixed",
          "ee0c569a36bc73f7df80ca36a590da853b30b56569615a9536c48e84fb2f1948",
          "07b6c750e6bc4766717c6effa37f900d61d342c0ff42b282cb59bf4429e4968a",
          "dd35de0e56e322389f16cd44f20ea357b03355c7dc632aac253b8c16f32d8d7d",
        ],
        [
          "heal",
          "bcf41029b17a683dd48819c59d8264977443cef7f5255b9fb515bededb3e84a3",
          "314dc8162620bac0605449711ed8bb4e0fdbedb16a26a318264f157ccaee66ae",
          "779235b5f7d3a4dd83519cca56e144eff5f6dea8ddd144fa9aae2c6a5bcad46b",
        ],
        [
          "fixedHeal",
          "34ee19f887a7616e0b379ed7517275a90d3150bef6b83d12c30be46fdabfa1ae",
          "ae7acac7a20e827737da2c60993fa0644dba6beb7743fd18c929cb4c6a2c1b46",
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
        "40fedaa441ff2817e3f45d990de0328f8a6687fd5bfd60232d105b36ff683bb1",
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
          "0ee1aeefe37a3cb543ce1118b13d1fa4d44b50bf95c5217f9c42b7f02ccb7c34",
          "d8af2157be826625d7f8d3c37e5e790d19ef9b0f12a2bcbce5ec86902b1eddea",
          "e11e7b8eaaa2ef3e95a6afa062c1ed96faf4fb033f4236bc7cc54cb51d4aa370",
        ],
        [
          "refund",
          "e2175f88ded9f0df239372c72bcb61f86b62a75e0b3df386abdf786000b1aeb9",
          "ef0e3aed8c2b9ba08a57fd990f57695ebc3efa9888a93d20b12c234b0c17b7f7",
          "e50d3c14df3cfe0d23349f0cb79bf08761a368ed23b754b25255f3dd45d5e01d",
        ],
        [
          "longerLock",
          "2b8de9b88682e93dffd3e9dad224b3e0527e9b37ac2fe092f0a3ea7745b5594b",
          "51ce2a008129320f9c43b9324d6328bae9e9f61f194f96f83cacfd3f5a4a0154",
          "14e4c35781f3f396e606e6cfeea82ad24a7549b2fe1bf97e0b24f61718616d8e",
        ],
        [
          "intercepted",
          "196abac7c87ccf20186eaf30658839cc2296aaf4750d964f441233b204b6ee95",
          "95a6431cf7733d6813603b475453bd6a0f2c268e0eacae39514f1d52e1ab930b",
          "3a17ccc93b76a9818abb53be68b395487e3789e9a68907128fa7634daa3aadb2",
        ],
        [
          "pve",
          "24e5c88e076184be22fa3be1d18a4ed3e32f7c8bb9036aa07a40c92be338ebd6",
          "6585f2f47819fa261886da0ea42d2cb2a2785bb310840f2e5b7ba3151469110e",
          "79ead796569f7fe97b1c60e8c7c6f16bd4d3e6caad3b0d7f06e8a548e0148d30",
        ],
        [
          "unpoisoned",
          "7d5ccdb60956f922599b5658c504e0c8a6e32d0e2c74aaf4fdb68b5f48d2ad80",
          "650c9bcc46a7baff5c09a77cad79d15397dd658db3ce4fd1c2fa961a4bf348e5",
          "6bee02948b0187cec057497ce492fecf30a8ed6e1a52bbdfc853db3440b7f14e",
        ],
      ]
    `);
  });
});
