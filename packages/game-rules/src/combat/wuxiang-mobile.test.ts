import { DALEIYIN_PATH_ID, DALEIYIN_SKILL_ID, DALEIYIN_V6_DEFINITION } from '@daoyou/game-content/sects/daleiyin';
import { readMemory } from '@daoyou/combat-core/memory';
import { appendStatusInstance, barriersOf, statusesOf } from '@daoyou/combat-core/units';
import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { createBattle, resourceOf, resourceView, restoreBattle } from '@daoyou/combat-core';
import type { BattleSession, Command, LineupUnit, Ruleset, SkillDef } from '@daoyou/combat-core';
import { defaultAutoStrategy } from '@daoyou/game-content/combat/auto-strategies';
import { WUXIANG_PATH_ID as PATH, WUXIANG_RESOURCE_ID as RESOURCE, WUXIANG_SKILL_ID as SKILL, WUXIANG_STATUS_ID as STATUS, WUXIANG_V6_DEFINITION as SECT } from '@daoyou/game-content/sects/wuxiang';
import { COMBAT_V6_CHARACTER_BUILD_VERSIONS } from '@daoyou/game-domain/combat';
import { compileSectDefinitionV6 } from '../sects/compiler.js';
import { createEmptySectCombatProgressV6 } from '../sects/build-state.js';
import { connectedMeridianSelection } from '../sects/meridian-selection.js';
import { observeAutoBattle } from './auto-observation.js';
import { visibleOutgoingDamage, visibleSealHitChance } from './auto-scoring.js';
import { rankAutoActions } from './auto-utility.js';
import { daoyouRulesetV6 } from './daoyou/index.js';
import { combatV6Units } from './presentation.js';
import { replayRound, replaySeeker, startReplayTimeline } from './replay-timeline.js';

const ruleset: Ruleset = { ...daoyouRulesetV6,
  formulas: { ...daoyouRulesetV6.formulas, fluctuationMin: 1, fluctuationMax: 1, sealHitChance: () => 1, sealChanceCeil: 1 } };
const foe = (id: string, slot: number): LineupUnit => ({
  id, name: id, side: 1, kind: 'player', slot, level: 120,
  attrs: { hp: 30000, maxHp: 30000, magicDef: 400, speed: 100 },
});
const heal = { id: 'test.heal', name: '化冰', tags: ['support' as const], targeting: { side: 'ally' as const },
  effects: [{ type: 'heal' as const, power: 9999, fixedBase: true }] };

function setup(seed = 1, pathId: string = PATH.Compassion, slots: number[] = [], level = 120) {
  const path = SECT.paths.find(item => item.id === pathId)!;
  const progress = createEmptySectCombatProgressV6('wuxiang', path.id, Object.fromEntries(SECT.methods.map(method => [method.id, level])));
  progress.meridianDepth = 7;
  progress.meridianLoadouts.find(loadout => loadout.pathId === pathId)!.nodeIds =
    slots.map((slot, i) => path.nodes.find(item => item.layer === i + 1 && item.slot === slot)!.id);
  const compiled = compileSectDefinitionV6({ definition: SECT, progress, characterLevel: 180 });
  if (!compiled.ok) throw new Error(JSON.stringify(compiled));
  const build = compiled.projection;
  return {
    seed, ruleset, versions: COMBAT_V6_CHARACTER_BUILD_VERSIONS,
    skills: [...build.skills, heal], statusDefs: build.statusDefs,
    units: [
      { id: 's', name: '无相', side: 0, kind: 'player', slot: 0, level, resources: [
        ...build.resources, { id: 'combat.resource.rage', name: '战意', current: 130, max: 150 },
      ], attrs: { hp: 30000, maxHp: 30000, mp: 8000, maxMp: 8000, magicAtk: 500, speed: 70 },
      skills: build.activeSkillIds, passives: build.passiveSkillIds, skillLevels: build.skillLevels,
      skillOverrides: Object.fromEntries(build.skillOverrides.map(skill => [skill.id, skill])) },
      { id: 'a', name: '同伴', side: 0, kind: 'player', slot: 1, level: 120,
        attrs: { hp: 30000, maxHp: 30000, speed: 150, physicalAtk: 5000 } },
      foe('e', 0), { ...foe('f', 1), skills: [heal.id] }, foe('g', 2), foe('h', 3), foe('i', 4), foe('j', 5),
    ] satisfies LineupUnit[],
  };
}

function cast(skillId: string, ...targets: string[]): Command {
  return { type: 'skill', skillId, targets };
}

function round(battle: BattleSession, skill: Command, commands: Record<string, Command> = {}) {
  battle.submit('s', skill);
  for (const id of ['a', 'e', 'f', 'g', 'h', 'i', 'j']) {
    if (!battle.unit(id).flags.dead && !battle.unit(id).flags.downed) {
      battle.submit(id, commands[id] ?? (id === 'a' ? { type: 'defend' } : { type: 'attack', target: 's' }));
    }
  }
  const cursor = battle.log().length;
  battle.lockAndResolve();
  return battle.log().slice(cursor);
}

const count = (battle: BattleSession, color: string) => resourceView(resourceOf(battle.unit('s'), color)!);

describe('无相禅宗手游规则', () => {
  it('固定种子保留扩容、双向挤出、消耗和缩容的全量战报与回放', () => {
    const input = setup(71, PATH.Compassion, [1, 1, 1, 1, 1, 1, 2]);
    const timelineStart = createBattle(input);
    const timeline = startReplayTimeline(timelineStart.state, input.statusDefs, timelineStart.log().length - 1);
    const casts = [SKILL.Open, SKILL.Pierce, SKILL.Strike, SKILL.Pierce, SKILL.Strike, SKILL.Pierce, SKILL.Stars, SKILL.Ward];
    for (const id of casts) {
      const battle = timelineStart;
      for (const unit of battle.state.units) if (!unit.flags.downed && !unit.flags.dead)
        battle.submit(unit.id, unit.id === 's' ? cast(id, id === SKILL.Open ? 's' : id === SKILL.Ward ? 'a' : 'e') : { type: 'defend' });
      const collector = replayRound(timeline, battle.state, input.statusDefs, battle.log().length - 1);
      battle.lockAndResolve(collector.capture);
      collector.finish(battle.snapshot(), battle.log().length - 1);
    }
    const battle = timelineStart;
    const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
    expect(battle.log()).toContainEqual(expect.objectContaining({ type: 'chanceResolved', branchId: 'wuxiang.fire_mark' }));
    expect(battle.log().flatMap(event => event.type === 'mechanicTriggered' && event.mechanicId === 'wuxiang.overflow' ? [event.name] : []))
      .toMatchInlineSnapshot(`
        [
          "寂念溢出",
          "烈念溢出",
          "烈念溢出",
        ]
      `);
    expect([hash(battle.log()), hash(timeline), battle.snapshot().rngState]).toMatchInlineSnapshot(`
      [
        "04b26448918376c965794108cc306458bc5fd0c719fa7e8a4b1f3f0cc937c404",
        "f254fc268a01858c1a27ccd46fc203605b29267389fb80940d89e4ae2054ad77",
        1199730214,
      ]
    `);
    expect(replaySeeker(timeline)(timeline.frames.length).units).toEqual(combatV6Units(battle.snapshot(), input.statusDefs));
  });

  it('固定种子击倒后依序结算戒印、归念和续藏', () => {
    const summaries = [2, 3].map(slot => {
      const input = setup(841, PATH.Compassion, [2, 2, 2, slot, 2, 2, 2]);
      const battle = createBattle(input);
      round(battle, cast(SKILL.Open, 's'));
      battle.unit('e').attrs.hp = 1;
      const timeline = startReplayTimeline(battle.state, input.statusDefs, battle.log().length - 1);
      for (const unit of battle.state.units) battle.submit(unit.id, unit.id === 's' ? cast(SKILL.Pierce, 'e') : { type: 'defend' });
      const trace = replayRound(timeline, battle.state, input.statusDefs, battle.log().length - 1);
      battle.lockAndResolve(trace.capture);
      trace.finish(battle.snapshot(), battle.log().length - 1);
      const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
      return [hash(battle.log()), hash(timeline), battle.snapshot().rngState];
    });
    expect(summaries).toMatchInlineSnapshot(`
      [
        [
          "5e126a393cb178a2ef7332d09d70b1d1f12895dc2551947b3c22ce04120337b0",
          "86180de5eb1c8aa55721a5f4d5df0ca7b5dbdafbfd369bacf50f6fac0f950d44",
          4167085743,
        ],
        [
          "6dcce6be00278e084578a9b89fa2b769bf98837fe237e08cdf0bc451f74fdca1",
          "f56c6e79c16320f98acc268163277a5f4f5f9c4a7bfb393220e3d4c37293deee",
          1703684260,
        ],
      ]
    `);
  });

  it('固定种子保留法连前的有效段数和施法前的冰封状态', () => {
    const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
    const snapshots = (['repeat', 'alreadyFrozen', 'burn'] as const).map(scenario => {
      const input = setup(71);
      const sealHitChance = vi.fn<Ruleset['formulas']['sealHitChance']>(() => 1);
      input.ruleset = { ...ruleset, formulas: { ...ruleset.formulas, sealHitChance } };
      if (scenario === 'repeat') {
        const repeat: SkillDef = {
          id: 'test.spell-repeat', name: '法连', tags: ['passive'], targeting: { side: 'self' }, effects: [],
          innate: { spellRepeat: { chance: 1, factor: 0.6 } },
        };
        input.skills.push(repeat);
        input.units[0].passives = [...(input.units[0].passives ?? []), repeat.id];
      }
      const battle = createBattle(input);
      if (scenario === 'alreadyFrozen') {
        round(battle, cast(SKILL.Strike, 'e'));
        expect(statusesOf(battle.unit('e')).map(status => status.id)).toContain(STATUS.Ice);
        battle.unit('s').attrs.magicAtk = 2000;
        battle.unit('s').attrs.speed = 2000;
        sealHitChance.mockClear();
      }
      const timeline = startReplayTimeline(battle.state, input.statusDefs, battle.log().length - 1);
      for (const unit of battle.state.units)
        battle.submit(unit.id, unit.id === 's' ? cast(scenario === 'burn' ? SKILL.Burn : SKILL.Strike, 'e') :
          unit.id === 'e' && scenario === 'alreadyFrozen' ? { type: 'attack', target: 's' } : { type: 'defend' });
      const firstEvent = battle.log().length;
      const trace = replayRound(timeline, battle.state, input.statusDefs, firstEvent - 1);
      battle.lockAndResolve(trace.capture);
      const snapshot = battle.snapshot();
      trace.finish(snapshot, battle.log().length - 1);
      expect(sealHitChance.mock.calls.map(args => args[3])).toEqual(scenario === 'alreadyFrozen' ? [] : [scenario === 'burn' ? 18 : 14]);
      if (scenario === 'repeat')
        expect(battle.log().slice(firstEvent).filter(event => event.type === 'damage' && event.sourceId === 's')).toHaveLength(4);
      if (scenario === 'alreadyFrozen')
        expect(battle.log().slice(firstEvent)).toContainEqual(expect.objectContaining({ type: 'statusRemoved', statusId: STATUS.Ice, reason: 'barrier-broken' }));
      expect(replaySeeker(timeline)(timeline.frames.length).units).toEqual(combatV6Units(snapshot, input.statusDefs));
      return [hash(battle.log()), hash(timeline), snapshot.rngState];
    });
    expect(snapshots).toMatchInlineSnapshot(`
      [
        [
          "11dbf1fbb041925403a493b32108779ed87b650966875fe005cff7e837f0f4b4",
          "2e113a4d4b55d2c7f06d2f297ebfb3d72312f6b739f7dbda7a9444aca162cd17",
          71,
        ],
        [
          "7fb8d18793465000915a1f7db159b1b180842c1fa8768eadb805b58eaac5e720",
          "180f359d46dacf0eee898f94e1274f76af497326924e1bf6a691829037a32a42",
          2335519160,
        ],
        [
          "bc267473379752cd84daccfba3c32efc6c746d2db7cc41278c499610e18f6363",
          "578a1204b3f08420602ea857dacfe86fe1a1c1326399bfeb5f570db5cf120e83",
          71,
        ],
      ]
    `);
  });

  it('两派第六层各列都连向唯一中心终点，默认战术只用新技能', () => {
    for (const path of SECT.paths) {
      const choices = path.nodes.filter(node => node.layer === 7 && !node.automatic);
      expect(choices).toHaveLength(1);
      expect(choices[0].slot).toBe(2);
      for (const slot of [1, 2, 3]) {
        const route = path.nodes.filter(node => node.layer < 7 && node.slot === slot);
        expect(connectedMeridianSelection(path, [...route.map(node => node.id), choices[0].id])).toContain(choices[0].id);
      }
      const defaults = defaultAutoStrategy(path.id);
      expect(defaults?.rules.every(rule => rule.action.type !== 'skill' ||
        SECT.skills.map(skill => skill.definition.id).includes(rule.action.skillId))).toBe(true);
    }
  });

  it('固定种子保留魔临无间在单色和混色分配下的攻击顺序', () => {
    const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
    const results = [
      { seed: 29, level: 69, targets: ['e', 'f', 'g', 'h', 'i', 'j'], amounts: Array(6).fill(195) },
      { seed: 71, level: 70, targets: ['e', 'f', 'g', 'h', 'i', 'e', 'e', 'e', 'e'], amounts: [...Array(5).fill(196), ...Array(4).fill(133)] },
      { seed: 2046, level: 90, targets: Array<string>(10).fill('e'), amounts: Array(10).fill(137) },
    ].map(({ seed, level, targets, amounts }) => {
      const input = setup(seed, PATH.Compassion, [], level);
      const battle = createBattle(input);
      const timeline = startReplayTimeline(battle.state, input.statusDefs, battle.log().length - 1);
      for (const unit of battle.state.units)
        battle.submit(unit.id, unit.id === 's' ? cast(SKILL.Overload, 'e') : { type: 'defend' });
      const trace = replayRound(timeline, battle.state, input.statusDefs, battle.log().length - 1);
      battle.lockAndResolve(trace.capture);
      const snapshot = battle.snapshot();
      trace.finish(snapshot, battle.log().length - 1);
      expect(battle.log().flatMap(event => event.type === 'damage' && event.sourceId === 's' ? [event.targetId] : [])).toEqual(targets);
      expect(battle.log().flatMap(event => event.type === 'damage' && event.sourceId === 's' ? [event.amount] : [])).toEqual(amounts);
      expect(replaySeeker(timeline)(timeline.frames.length).units).toEqual(combatV6Units(snapshot, input.statusDefs));
      return [hash(battle.log()), hash(timeline), snapshot.rngState];
    });
    expect(results).toMatchInlineSnapshot(`
      [
        [
          "d85e8ea4dea67cfc4a371d9fbedb69a89cb26cbf58d80528746dcc86e0a9c215",
          "e701b3e887bc120cd91ffe11e17939e10288971594963a11c23b70c59ed7a8b1",
          1767624645,
        ],
        [
          "3f33719614aed2923cf9f97cf439266e652ec8d60fe7becd9561de6c7551eb18",
          "5897df144951fc038c8519c5151099dbe566cf1b1a83b05fe1cf34da7c300a18",
          3599190500,
        ],
        [
          "8773082e716bf0f033043c05f81384ddc224e18022bc737418513bf3bcc309ee",
          "72237176b173582652011886688ccc36004f7970154be4a179abcc0865d0d8fc",
          1135790992,
        ],
      ]
    `);
  });

  it('混色依入队先后溢出，跨回合恢复保留顺序，护盾使用施放时念数', () => {
    const input = setup();
    const battle = createBattle(input);
    round(battle, cast(SKILL.Pierce, 'e'));
    round(battle, cast(SKILL.Strike, 'e'));
    expect(count(battle, RESOURCE.Still).positions).toEqual([0]);
    expect(count(battle, RESOURCE.Fierce).positions).toEqual([1]);

    const snapshot = battle.snapshot();
    const owner = snapshot.units.find(unit => unit.id === 's')!;
    for (const color of [RESOURCE.Still, RESOURCE.Fierce]) {
      const resource = resourceOf(owner, color)!;
      expect(resource).not.toHaveProperty('current');
      Object.assign(resource, { current: resource.positions!.length });
    }
    const restored = restoreBattle(input, snapshot, battle.log());
    const events = round(restored, cast(SKILL.Strike, 'e'));
    expect(events).toEqual(round(battle, cast(SKILL.Strike, 'e')));
    expect(count(restored, RESOURCE.Fierce).positions).toEqual([0, 1]);
    expect(events.some(event => event.type === 'mechanicTriggered' && event.name === '寂念溢出')).toBe(true);
    round(restored, cast(SKILL.Ward, 'a'));
    const ward = statusesOf(restored.unit('a')).find(effect => effect.id === STATUS.Ward);
    expect(ward?.damageTakenSpell).toBeCloseTo(0.9);
    expect(barriersOf(restored.unit('a'))[0]?.current).toBe(1050);
    expect(count(restored, RESOURCE.Fierce).current).toBe(2);
  });

  it('开藏期间只有斩业火本体享受开藏的法防忽视', () => {
    const battle = createBattle(setup());
    round(battle, cast(SKILL.Open, 's'));
    for (let i = 0; i < 3; i++) round(battle, cast(SKILL.Pierce, 'e'));
    expect(count(battle, RESOURCE.Still).current).toBe(3);

    const events = round(battle, cast(SKILL.Pierce, 'e'));
    const damage = events.flatMap(event => event.type === 'damage' && event.sourceId === 's'
      ? [[event.targetId, event.amount]] : []);
    expect(damage).toEqual([['e', 385], ['f', 385], ['g', 347]]);
  });

  it('已有冰封与休息重合时，同一次主行动消耗冰封', () => {
    const input = setup();
    const battle = createBattle({ ...input, statusDefs: [...input.statusDefs,
      { id: 'rest', kind: 'rest', name: '休息', selfRestriction: 'rest' }] });
    round(battle, cast(SKILL.Strike, 'e'));
    expect(statusesOf(battle.unit('e')).some(effect => effect.id === STATUS.Ice)).toBe(true);
    battle.applyStatus('e', 'rest', 1);

    const events = round(battle, { type: 'defend' });
    expect(events).toContainEqual({ type: 'statusRemoved', unitId: 'e', statusId: STATUS.Ice, reason: 'consumed' });
    expect(events).toContainEqual({ type: 'actionSkip', unitId: 'e', reason: 'seal-all' });
    expect(round(battle, { type: 'defend' }, { e: { type: 'defend' } })).toContainEqual(
      expect.objectContaining({ type: 'actionStart', unitId: 'e', command: { type: 'defend' } }));
  });

  it.each([
    [59, 376, 119], [60, 399, 119], [69, 406, 121], [70, 430, 121], [89, 445, 125], [90, 468, 147],
  ])('心法 %i 级的群法忽防与单法逐段附伤按各自阈值生效', (level, stars, burn) => {
    for (const [skill, amount] of [[SKILL.Stars, stars], [SKILL.Burn, burn]] as const) {
      const battle = createBattle(setup(1, PATH.Compassion, [], level));
      const events = round(battle, cast(skill, 'e'));
      expect(events.flatMap(event => event.type === 'damage' && event.sourceId === 's' ? [event.amount] : []))
        .toEqual([amount, amount, amount]);
    }
  });

  it.each([
    // 三念需要开藏，额外忽视 12% 法防。
    [0, 492, 160], [1, 555, 194], [2, 618, 228], [3, 743, 288],
  ])('消耗 %i 枚同色念，群法各靶不分灵，单法各段等倍率', (stacks, stars, burn) => {
    for (const [builder, spender, amount] of [
      [SKILL.Pierce, SKILL.Stars, stars], [SKILL.Strike, SKILL.Burn, burn],
    ] as const) {
      const battle = createBattle(setup());
      if (stacks === 3) round(battle, cast(SKILL.Open, 's'));
      for (let i = 0; i < stacks; i++) round(battle, cast(builder, 'j'));
      const events = round(battle, cast(spender, 'e'));
      expect(events.flatMap(event => event.type === 'damage' && event.sourceId === 's' ? [event.amount] : []))
        .toEqual(Array(3 + stacks).fill(amount));
    }
  });

  it.each([[SKILL.Pierce, SKILL.Stars, 705], [SKILL.Strike, SKILL.Burn, 273]] as const)(
    '%s 蓄两念后，耗念倍率先于修炼结算，修炼平值不随念数放大', (builder, spender, amount) => {
      const battle = createBattle(setup());
      battle.unit('s').attrs.spellCultivate = 12;
      for (let i = 0; i < 2; i++) round(battle, cast(builder, 'j'));
      const events = round(battle, cast(spender, 'e'));
      expect(events.find(event => event.type === 'damage' && event.sourceId === 's')).toMatchObject({ amount });
    });

  it('按两枚寂念扣五个目标的法力，并清空寂念', () => {
    const battle = createBattle(setup());
    round(battle, cast(SKILL.Pierce, 'e'));
    round(battle, cast(SKILL.Pierce, 'e'));
    const quote = battle.queryCommands('s').skills.find(option => option.skillId === SKILL.Stars)!;
    expect([quote.targetCount, quote.costs.mp]).toEqual([5, 250]);
    const events = round(battle, cast(SKILL.Stars, 'e'));
    expect(events.filter(e => e.type === 'damage' && e.sourceId === 's').map(e => e.amount)).toEqual([618, 618, 618, 618, 618]);
    expect(count(battle, RESOURCE.Still).current).toBe(0);
  });

  it.each([[SKILL.Strike, 14], [SKILL.Burn, 18]] as const)(
    '%s 的有效段数以百分数传入实战与自动估分的封印公式',
    (skillId, basePercent) => {
      const input = setup();
      const sealHitChance = vi.fn(daoyouRulesetV6.formulas.sealHitChance);
      input.ruleset = { ...ruleset, formulas: { ...daoyouRulesetV6.formulas, sealHitChance } };
      const battle = createBattle(input);
      const observed = observeAutoBattle(battle.snapshot(), 's', input.statusDefs);
      const candidate = rankAutoActions(observed, 's', input.skills, input.statusDefs, battle.queryCommands('s'))
        .find(({ command }) => command.type === 'skill' && command.skillId === skillId && command.targets[0] === 'e')!;
      const source = observed.units.find(unit => unit.id === 's')!;
      expect(candidate.benefits.control).toBeCloseTo(14 * visibleSealHitChance(source, 120, 120, basePercent));

      round(battle, cast(skillId, 'e'));
      expect(sealHitChance).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ id: 's' }), expect.objectContaining({ id: 'e' }),
        120, basePercent, 0, daoyouRulesetV6.formulas.sealChanceCeil,
      );
    },
  );

  it('一劫为魔的附伤与当段法伤一起承受结果减免', () => {
    const input = setup();
    const mitigation: SkillDef = {
      id: 'test.spell-mitigation', name: '承伤减免', tags: ['passive'], targeting: { side: 'self' }, effects: [],
      modifiers: [{ when: { requireKind: 'spell', damageOrigins: ['action-direct'] }, damageTakenBonus: -0.08 }],
    };
    input.skills.push(mitigation);
    input.units[2].passives = [mitigation.id];
    const events = round(createBattle(input), cast(SKILL.Burn, 'e'));
    expect(events.filter(event => event.type === 'damage' && event.sourceId === 's').map(event => event.amount))
      .toEqual([147, 147, 147]);
  });

  it('自动估分只给魔临无间命中本人火纹的寂念伤害加成', () => {
    const input = setup();
    const battle = createBattle(input);
    const observed = observeAutoBattle(battle.snapshot(), 's', input.statusDefs);
    const source = observed.units.find(unit => unit.id === 's')!;
    const target = observed.units.find(unit => unit.id === 'e')!;
    const options = battle.queryCommands('s');
    const offense = () => rankAutoActions(observed, 's', input.skills, input.statusDefs, options)
      .find(({ command }) => command.type === 'skill' && command.skillId === SKILL.Overload && command.targets[0] === 'e')!
      .benefits.offense;
    const baseline = offense();
    const fire = {
      id: STATUS.Fire, kind: 'wuxiang.fire_mark', sourceId: 'a', remainingRounds: 4, stacks: 1,
      appliedRound: 1, speedMod: 0, attrMods: {}, damageTakenPhysical: 1, damageTakenSpell: 1, healTaken: 1, healDealt: 1,
    };
    appendStatusInstance(target, fire);
    expect(offense()).toBe(baseline);

    fire.sourceId = source.id;
    const stillDamage = visibleOutgoingDamage({ source, family: 'spell', coeff: 0.50, targetCount: 1, power: 72, skillLevel: 120 });
    expect(offense() - baseline).toBeCloseTo(stillDamage * 0.10 / source.attrs.maxHp * 100);
  });

  it('开藏扩为三格，终点与开藏只合并判一次，驱散保留最早两念', () => {
    const dispel: SkillDef = { id: 'test.dispel', name: '驱散', tags: ['support'],
      targeting: { side: 'enemy' as const },
      effects: [{ type: 'changeStatuses', selection: { match: { statusIds: [STATUS.Open], dispellable: true }, order: 'category', maxCount: 1 },
        change: { operation: 'remove', matchReplacement: true }, guard: 'group', fallbackSelf: true }] };
    const input = setup(1, PATH.Compassion, [1, 1, 1, 1, 1, 1, 2]);
    input.skills.push(dispel);
    input.units[3].skills = [dispel.id];
    const battle = createBattle(input);
    round(battle, cast(SKILL.Open, 's'));
    expect(count(battle, RESOURCE.Still).max).toBe(3);
    const charge = round(battle, cast(SKILL.Pierce, 'e'));
    expect(charge.filter(event => event.type === 'chanceResolved' && event.branchId === 'wuxiang.extra_thought'))
      .toEqual([expect.objectContaining({ chance: 0.70 })]);
    for (let i = 0; i < 2 && count(battle, RESOURCE.Still).current + count(battle, RESOURCE.Fierce).current < 3; i++) {
      round(battle, cast(SKILL.Strike, 'e'));
    }
    expect(count(battle, RESOURCE.Still).current + count(battle, RESOURCE.Fierce).current).toBe(3);
    const events = round(battle, { type: 'defend' }, { f: cast(dispel.id, 's') });
    expect(count(battle, RESOURCE.Still).max).toBe(2);
    expect(count(battle, RESOURCE.Still).current + count(battle, RESOURCE.Fierce).current).toBe(2);
    expect(events.some(event => event.type === 'mechanicTriggered' && event.mechanicId === 'wuxiang.overflow')).toBe(false);
  });

  it.each(['barrier-melted', 'barrier-broken'])('我入地狱承接迷心障，冰层随封印迁移并在承接者身上解除：%s', reason => {
    const input = setup();
    const definition = DALEIYIN_V6_DEFINITION;
    const path = definition.paths.find(item => item.id === DALEIYIN_PATH_ID.Vigil)!;
    const progress = createEmptySectCombatProgressV6(definition.id, path.id,
      Object.fromEntries(definition.methods.map(method => [method.id, 90])));
    progress.meridianDepth = 7;
    progress.meridianLoadouts.find(loadout => loadout.pathId === path.id)!.nodeIds =
      path.nodes.filter(node => node.slot === 2).map(node => node.id);
    const compiled = compileSectDefinitionV6({ definition, progress, characterLevel: 180 });
    if (!compiled.ok) throw new Error(JSON.stringify(compiled.diagnostics));
    const build = compiled.projection;
    const battle = createBattle({ ...input, skills: [...input.skills, ...build.skills],
      statusDefs: [...input.statusDefs, ...build.statusDefs],
      units: input.units.map(unit => unit.id !== 'g' ? unit : {
        ...unit, level: 180, skills: build.activeSkillIds, passives: build.passiveSkillIds,
        skillLevels: build.skillLevels, tags: build.unitTags,
        attrs: { ...unit.attrs, mp: 1000, maxMp: 1000, speed: 300 },
      }),
    });
    battle.unit('s').attrs.speed = 500;
    battle.unit('f').attrs.speed = 200;
    const commands: Record<string, Command> = {
      s: cast(SKILL.Strike, 'e'), g: cast(DALEIYIN_SKILL_ID.Transfer, 'e'),
      ...reason === 'barrier-melted' ? { f: cast(heal.id, 'g') } : { a: { type: 'attack' as const, target: 'g' } },
    };
    for (const unit of battle.state.units) battle.submit(unit.id, commands[unit.id] ?? { type: 'defend' });
    let transferred = false;
    battle.lockAndResolve(() => {
      const owner = battle.unit('g');
      if (!statusesOf(owner).some(status => status.id === STATUS.Ice)) return;
      transferred = true;
      expect(barriersOf(battle.unit('e'))).toHaveLength(0);
      expect(barriersOf(owner)).toMatchObject([{ current: 685, sourceId: 's' }]);
    });
    expect(transferred).toBe(true);
    expect(battle.log()).toContainEqual(expect.objectContaining({
      type: 'statusRemoved', unitId: 'g', statusId: STATUS.Ice, reason,
    }));
    expect(barriersOf(battle.unit('g'))).toHaveLength(0);
  });

  it('破冰追击享受开藏的法防忽视，不扣费或产念，治疗化冰不会追击', () => {
    let followed = false;
    let observedMelt = false;
    for (let seed = 1; seed <= 24 && (!followed || !observedMelt); seed++) {
      const input = setup(seed, PATH.Wrath, [1, 1, 1, 1, 1, 1, 2]);
      const battle = createBattle(input);
      round(battle, cast(SKILL.Open, 's'));
      round(battle, cast(SKILL.Strike, 'e'));
      expect(statusesOf(battle.unit('e')).some(s => s.id === STATUS.Ice)).toBe(true);
      if (!observedMelt) {
        const healing = createBattle(input);
        round(healing, cast(SKILL.Strike, 'e'));
        // 治疗者在目标之前行动，冰层不会被该目标的主行动先消耗。
        healing.unit('f').attrs.speed = 170;
        const log = round(healing, { type: 'defend' }, { f: cast(heal.id, 'e') });
        observedMelt = log.some(event => event.type === 'statusRemoved' && event.reason === 'barrier-melted');
        expect(log.some(event => event.type === 'chanceResolved' && event.branchId === 'wuxiang.ice_followup')).toBe(false);
      }
      const before = count(battle, RESOURCE.Fierce).current;
      const log = round(battle, { type: 'defend' }, { a: { type: 'attack', target: 'e' } });
      if (!log.some(event => event.type === 'mechanicTriggered' && event.mechanicId === 'wuxiang.ice_followup')) continue;
      followed = true;
      const damage = log.flatMap(event => event.type === 'damage' && event.sourceId === 's' ? [event.amount] : []);
      expect(damage).toEqual([206, 206]);
      expect(count(battle, RESOURCE.Fierce).current).toBe(before);
      expect(log.some(event => event.type === 'mpCost' && event.unitId === 's')).toBe(false);
    }
    expect([followed, observedMelt]).toEqual([true, true]);
  });

  it('固定种子保留破冰补念、追击和化冰的战报与回放', () => {
    const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
    const results = (['break', 'heal'] as const).map(scenario => {
      const input = setup(7, PATH.Wrath, [1, 1, 1, 1, 1, 1, 2]);
      const breaker: SkillDef = { id: 'test.break', name: '碎冰', tags: ['spell'],
        targeting: { side: 'enemy' }, effects: [{ type: 'strike', kind: 'fixed', power: 2500 }] };
      input.skills.push(breaker);
      input.units[1].skills = [breaker.id];
      input.units[3].attrs.speed = 170;
      const battle = createBattle(input);
      for (const unit of battle.state.units)
        battle.submit(unit.id, unit.id === 's' ? cast(SKILL.Burn, 'e') : { type: 'defend' });
      battle.lockAndResolve();
      expect(statusesOf(battle.unit('e')).some(status => status.id === STATUS.SpenderIce)).toBe(true);
      const timeline = startReplayTimeline(battle.state, input.statusDefs, battle.log().length - 1);
      for (const unit of battle.state.units) {
        const command = unit.id === 'a' && scenario === 'break' ? cast(breaker.id, 'e') :
          unit.id === 'f' && scenario === 'heal' ? cast(heal.id, 'e') :
          unit.id === 'e' ? { type: 'attack' as const, target: 's' } : { type: 'defend' as const };
        battle.submit(unit.id, command);
      }
      const cursor = battle.log().length;
      const trace = replayRound(timeline, battle.state, input.statusDefs, cursor - 1);
      let fractureRound = 0;
      battle.lockAndResolve((state, seq) => {
        trace.capture(state, seq);
        fractureRound = readMemory(state.units.find(unit => unit.id === 's'), 'wuxiang_fracture') ?? fractureRound;
      });
      const snapshot = battle.snapshot();
      trace.finish(snapshot, battle.log().length - 1);
      const events = battle.log().slice(cursor);
      expect(events.flatMap(event => event.type === 'chanceResolved' && event.sourceId === 's' ? [event.branchId] : []))
        .toEqual(scenario === 'break' ? ['wuxiang.fracture', 'wuxiang.ice_followup'] : []);
      expect(count(battle, RESOURCE.Fierce).current).toBe(scenario === 'break' ? 1 : 0);
      if (scenario === 'break') expect(events).toContainEqual(expect.objectContaining({ type: 'statusApplied', statusId: STATUS.FollowUpIce }));
      expect(replaySeeker(timeline)(timeline.frames.length).units).toEqual(combatV6Units(snapshot, input.statusDefs));
      expect(readMemory(battle.unit('s'), 'wuxiang_fracture')).toBeUndefined();
      return [hash(battle.log()), hash(timeline), snapshot.rngState, fractureRound];
    });
    expect(results).toMatchInlineSnapshot(`
      [
        [
          "1cb510de42b1017304d7fa1ebc11b6cf582e6a826c05cb1c4103ed264335ff75",
          "eb8b2663230665aba30fadf86435d6cb9b19573e6608ccd5b717f62595231068",
          3663131633,
          2,
        ],
        [
          "3640a6ba900c16636ac10772763468bd7b0f7bb26aa7fb43321c8b4ae1a1b51e",
          "829eb0d4d0dbc498c2d71006f0067da6187c90d409d20aa11e7707b5afd01923",
          3663131633,
          0,
        ],
      ]
    `);
  });

  it('火纹只附首目标，额外蓄念和绝技的费用均按各自入口结算', () => {
    let marked = false;
    for (let seed = 1; seed <= 16 && !marked; seed++) {
      const battle = createBattle(setup(seed, PATH.Compassion, [1, 1, 1, 1, 1, 1, 2]));
      const charge = round(battle, cast(SKILL.Pierce, 'e'));
      expect(charge.find(event => event.type === 'chanceResolved' && event.branchId === 'wuxiang.extra_thought')).toMatchObject({ chance: 0.30 });
      const next = round(battle, cast(SKILL.Stars, 'e'));
      marked = next.some(event => event.type === 'statusApplied' && event.statusId === STATUS.Fire);
      if (marked) {
        expect(next.filter(e => e.type === 'statusApplied' && e.statusId === STATUS.Fire)).toEqual([{ type: 'statusApplied', unitId: 'e', statusId: STATUS.Fire, duration: 4 }]);
        const mark = statusesOf(battle.unit('e')).find(status => status.id === STATUS.Fire)!;
        expect(mark.tickSkillLevel).toBe(battle.unit('s').skillLevels[SKILL.Stars]);
        expect(mark.tickHpPower).toBe(50);
        battle.unit('s').attrs.magicAtk = 1000;
      }
      const castUltimate = round(battle, cast(SKILL.Overload, 'e'));
      if (marked) expect(castUltimate).toContainEqual(expect.objectContaining({
        type: 'damage', kind: 'fixed', amount: 50, targetId: 'e',
      }));
      expect(castUltimate.some(event => event.type === 'mechanicTriggered' && event.mechanicId === 'wuxiang.ultimate')).toBe(true);
      expect(castUltimate.find(e => e.type === 'resourceChanged' && e.resourceId === 'combat.resource.rage')).toMatchObject({ before: 130, after: 0 });
    }
    expect(marked).toBe(true);
  });
});
