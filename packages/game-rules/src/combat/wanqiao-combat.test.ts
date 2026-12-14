import { readMemory, storeMemory } from '@daoyou/combat-core/memory';
import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBattle } from '@daoyou/combat-core/session';
import { SeededRng } from '@daoyou/combat-core/rng';
import { barriersOf, effectiveAttrs, placeBarrierInstance, statusesOf } from '@daoyou/combat-core/units';
import { createDaoRageGainPassive, DAO_RAGE_RESOURCE } from '@daoyou/game-content/equipment/special';
import type { Command, CreateBattleInput, LineupUnit, SkillDef } from '@daoyou/combat-core/types';
import {
  WANQIAO_V6_DEFINITION as definition, WANQIAO_SKILL_ID as skillId,
  WANQIAO_STATUS_ID as statusId, WANQIAO_RESOURCE_ID as resourceId,
} from '@daoyou/game-content/sects/wanqiao';
import { COMBAT_V6_CHARACTER_BUILD_VERSIONS as versions } from '@daoyou/game-domain/combat';
import type { MeridianNodeDefV6, SectCombatProgressV6 } from '@daoyou/game-domain/combat';
import { compileSectDefinitionV6 } from '../sects/compiler.js';
import { daoyouRulesetV6 } from './daoyou/index.js';
import { combatV6Units } from './presentation.js';
import { replayRound, replaySeeker, startReplayTimeline } from './replay-timeline.js';

type Path = 'resonance' | 'subtlety';

function project(pathName: Path = 'resonance', positions: string[] = [], breathLevel = 180) {
  const path = definition.paths.find(p => p.id.endsWith(`.${pathName}`))!;
  const chosen = positions.map(position => {
    const [layer, slot] = position.split('.').map(Number);
    const node = path.nodes.find(n => n.layer === layer && n.slot === slot && !n.automatic);
    if (!node) throw new Error(`Unknown node ${pathName}/${position}`);
    return node;
  });
  const depth = Math.max(0, ...chosen.map(n => n.layer));
  const findRoute = (layer: number, route: MeridianNodeDefV6[]): MeridianNodeDefV6[] | undefined => {
    if (layer > depth) return route;
    const required = chosen.find(n => n.layer === layer);
    const candidates = required ? [required] : [2, 1, 3].flatMap(slot => path.nodes.filter(n => n.layer === layer && n.slot === slot && !n.automatic));
    for (const node of candidates) {
      if (route.length && Math.abs(route.at(-1)!.slot - node.slot) > 1) continue;
      const found = findRoute(layer + 1, [...route, node]);
      if (found) return found;
    }
    return undefined;
  };
  const route = findRoute(1, []);
  if (!route) throw new Error(`Disconnected route ${pathName}/${positions.join(',')}`);
  const progress: SectCombatProgressV6 = {
    version: 1, sectId: 'wanqiao', activePathId: path.id,
    methods: Object.fromEntries(definition.methods.map(m => [m.id, m.slot === 6 ? breathLevel : 180])),
    meridianDepth: depth as SectCombatProgressV6['meridianDepth'],
    meridianLoadouts: [
      { pathId: definition.paths[0].id, revision: 0, nodeIds: path.id === definition.paths[0].id ? route.map(n => n.id) : [] },
      { pathId: definition.paths[1].id, revision: 0, nodeIds: path.id === definition.paths[1].id ? route.map(n => n.id) : [] },
    ],
  };
  const result = compileSectDefinitionV6({ definition, progress, characterLevel: 180 });
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  return result.projection;
}

const attrs = { hp: 10000, maxHp: 10000, mp: 100000, maxMp: 100000, speed: 1000,
  physicalAtk: 1000, physicalDef: 300, magicAtk: 1000, magicDef: 300, critRate: 0, spellCritRate: 0 };

function musician(id: string, projection: ReturnType<typeof project>, slot = 0): LineupUnit {
  return { id, name: id, side: 0, kind: 'player', level: 180, slot,
    attrs: { ...attrs, speed: 1000 - slot }, tags: projection.unitTags,
    skills: projection.activeSkillIds, passives: projection.passiveSkillIds,
    skillLevels: projection.skillLevels, skillOverrides: projection.skillOverrides,
    resources: [...projection.resources, { id: 'combat.resource.rage', name: '战意', current: 130, max: 150 }] };
}

function setup(path: Path = 'resonance', positions: string[] = [], options: { breathLevel?: number; seed?: number; secondMusician?: boolean } = {}) {
  const projection = project(path, positions, options.breathLevel);
  const input: CreateBattleInput = {
    seed: options.seed ?? 19, versions,
    ruleset: { ...daoyouRulesetV6, maxRounds: 30,
      formulas: { ...daoyouRulesetV6.formulas, fluctuationMin: 1, fluctuationMax: 1 } },
    skills: [...projection.skills], statusDefs: [...projection.statusDefs],
    units: [musician('s', projection), options.secondMusician ? musician('a', projection, 1) :
      { id: 'a', name: '同伴', side: 0, kind: 'player', level: 180, attrs: { ...attrs, speed: 500 } },
      ...Array.from({ length: 6 }, (_, slot) => ({ id: `t${slot}`, name: '敌手', side: 1 as const,
        kind: 'player' as const, level: 180, slot, attrs: { ...attrs, hp: 100000, maxHp: 100000, speed: 100 + slot, magicDef: 750 } }))],
  };
  return { input, projection };
}

type Battle = ReturnType<typeof createBattle>;
function round(battle: Battle, commands: Record<string, Command> = {}) {
  for (const unit of battle.state.units) if (!unit.flags.dead && !unit.flags.downed && !unit.flags.benched && !unit.flags.escaped)
    battle.submit(unit.id, commands[unit.id] ?? { type: 'defend' });
  battle.lockAndResolve();
}
const cast = (id: string, targets = ['t0']): Command => ({ type: 'skill', skillId: id, targets });
const chime = (battle: Battle, id = 's') => battle.unit(id).resources.find(r => r.id === resourceId.Chime)!;
const active = (battle: Battle, actor: string, status: string) => statusesOf(battle.unit(actor)).find(s => s.id === status);
const spellDamage = (battle: Battle, cursor = 0) => battle.log().slice(cursor)
  .filter(e => e.type === 'damage' && e.sourceId === 's' && e.kind === 'spell');
const roll = (...successes: number[]) => vi.spyOn(SeededRng.prototype, 'chance').mockImplementation(p => p >= 1 || successes.includes(p));
const option = (battle: Battle, skill: string) => battle.queryCommands('s').skills.find(o => o.skillId === skill)!;

afterEach(() => vi.restoreAllMocks());

describe('万窍山手游神通与经脉', () => {
  it.each([
    [60, 773, 970, 1221, 1850, 2301],
    [120, 806, 1043, 1255, 1990, 2512],
    [180, 839, 1117, 1288, 2131, 2723],
  ])('心法 %i 级的四项直接法术在无回响时按相同攻防差结算', (level, empty, charged, pierce, resonate, ultimate) => {
    roll();
    for (const [skill, q, amount] of [
      [skillId.Chorus, 0, empty], [skillId.Chorus, 6, charged], [skillId.Pierce, 0, pierce],
      [skillId.Resonate, 7, resonate], [skillId.Ultimate, 7, ultimate],
    ] as const) {
      const battle = createBattle(setup().input);
      battle.unit('s').skillLevels[skill] = level;
      chime(battle).current = q;
      round(battle, { s: cast(skill) });
      expect(spellDamage(battle)[0]).toMatchObject({ targetId: 't0', amount });
    }
  });

  it.each([
    [0, 948, 0.05], [1, 996, 0.07], [2, 1045, 0.09], [3, 1096, 0.11],
    [4, 1147, 0.14], [5, 1200, 0.18], [6, 1254, 0.22],
  ])('出手前 %i 息决定万壑倍率和裂云暴击，产息不影响本次打击', (q, amount, crit) => {
    const chance = roll();
    const chorus = createBattle(setup().input);
    chime(chorus).current = q;
    // 修炼差 12 对应倍率 1.10 和平值 25，窍息只放大修炼前的技能伤害。
    chorus.unit('s').attrs.spellCultivate = 12;
    round(chorus, { s: cast(skillId.Chorus) });
    expect(spellDamage(chorus)).toMatchObject(Array(4).fill({ amount }));
    expect(chime(chorus).current).toBe(q + 1);

    const pierce = createBattle(setup().input);
    chime(pierce).current = q;
    chance.mockClear();
    round(pierce, { s: cast(skillId.Pierce) });
    expect(chance).toHaveBeenCalledWith(crit);
    expect(spellDamage(pierce)).toMatchObject([{ amount: 1288 }]);
  });

  it('潮势只对修炼后的万壑结果加成，回响平值最后加入', () => {
    roll();
    const battle = createBattle(setup().input);
    const source = battle.unit('s');
    source.passives.push('wanqiao.passive.resonance.tide');
    source.attrs.spellCultivate = 12;
    chime(battle).current = 6;
    battle.applyStatus('s', statusId.Echo, 1);
    round(battle, { s: cast(skillId.Chorus) });
    expect(spellDamage(battle)).toMatchObject(Array(4).fill({ amount: Math.floor(1254 * 1.12 + 54) }));
  });

  it('固定种子保留越过满息门槛与余量回血的全量战报和回放', () => {
    const { input } = setup('resonance', ['6.3'], { seed: 149 });
    input.units[0].attrs.hp = 3500;
    input.units[0].resources!.find(resource => resource.id === resourceId.Chime)!.current = 5;
    const battle = createBattle(input);
    const timeline = startReplayTimeline(battle.state, input.statusDefs, battle.log().length - 1);
    for (const id of [skillId.Harmony, skillId.Pierce, skillId.Resonate]) {
      for (const unit of battle.state.units)
        battle.submit(unit.id, unit.id === 's' ? cast(id) : { type: 'defend' });
      const collector = replayRound(timeline, battle.state, input.statusDefs, battle.log().length - 1);
      battle.lockAndResolve(collector.capture);
      collector.finish(battle.snapshot(), battle.log().length - 1);
    }
    const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
    expect(battle.log().filter(event => event.type === 'heal' && event.targetId === 's')).toMatchInlineSnapshot(`
      [
        {
          "amount": 450,
          "hpAfter": 3950,
          "sourceId": "s",
          "targetId": "s",
          "type": "heal",
        },
      ]
    `);
    expect([hash(battle.log()), hash(timeline), battle.snapshot().rngState, chime(battle).current]).toMatchInlineSnapshot(`
      [
        "54444d11ae01351efb7ed6e15c5c509fd9da72b2819c0afd7fd4d1d54963973e",
        "b0c27afa49d367178d284d611b0c7ef7c838bc6491393f1de868247e8561c554",
        1831565962,
        0,
      ]
    `);
    expect(replaySeeker(timeline)(timeline.frames.length).units).toEqual(combatV6Units(battle.snapshot(), input.statusDefs));
  });

  it('同种子保留万窍打击、击倒附效、窍息和调息的结算顺序', () => {
    const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
    const cases = [
      { mode: 'chorus', skill: skillId.Chorus, q: 3, seed: 19 },
      { mode: 'answer', skill: skillId.Chorus, q: 2, seed: 24 },
      { mode: 'hold', skill: skillId.Chorus, q: 6, seed: 7 },
      { mode: 'pierce', skill: skillId.Pierce, q: 4, seed: 1 },
      { mode: 'followSave', skill: skillId.Pierce, q: 2, seed: 13 },
      { mode: 'resonate', skill: skillId.Resonate, q: 7, seed: 7 },
      { mode: 'ultimate', skill: skillId.Ultimate, q: 7, seed: 7 },
      { mode: 'fullShield', skill: skillId.Resonate, q: 7, seed: 31 },
      { mode: 'guard', skill: skillId.Resonate, q: 7, seed: 42 },
    ];
    const summaries = cases.map(({ mode, skill, q, seed }) => {
      const { input } = setup(undefined, [], { seed });
      input.statusDefs!.push({ id: 'test.guard', kind: 'test.guard', name: '首击拦截', category: 'buff', interceptHostileAction: true });
      if (mode === 'pierce') input.units.find(unit => unit.id === 't0')!.kind = 'npc';
      const battle = createBattle(input);
      const source = battle.unit('s');
      const target = battle.unit('t0');
      const nodes = (path: Path, keys: string[]) => source.passives.push(...keys.map(key => `wanqiao.passive.${path}.${key}`));
      chime(battle).current = q;
      target.attrs.hp = 400;
      if (q === 7) {
        battle.applyStatus('s', statusId.Gathered, 1);
        battle.applyStatus('s', statusId.Echo, 1);
        storeMemory(source, 'wanqiao_blood_attack', 28, 1, 'battle');
      }
      if (mode === 'chorus' || mode === 'answer') {
        nodes('resonance', ['opening', 'tide', 'solo', 'hundred', 'voices', 'wind_boost', 'long_song']);
        nodes('subtlety', ['return_line', 'listen', 'star_voice']);
        battle.applyStatus('s', statusId.WindSelf, 4);
        battle.applyStatus('s', statusId.Harmony, 2);
        battle.applyStatus('s', statusId.Hundred, 1);
        active(battle, 's', statusId.Hundred)!.attrMods.magicAtk = 36;
        if (mode === 'answer') storeMemory(source, 'wanqiao_answer', true, 1, 'battle');
      }
      if (mode === 'hold') nodes('resonance', ['hold']);
      if (mode === 'pierce' || mode === 'followSave') {
        nodes('subtlety', ['follow_up', 'hunter', 'keen', 'returning_tide']);
        battle.unit('t1').attrs.hp = 100;
        battle.unit('t2').attrs.hp = 100;
        if (mode === 'followSave') battle.hooks.on('onFatal', ({ target }) => {
          if (target?.id === 't1') target.attrs.hp = 1;
        });
      }
      if (mode === 'resonate' || mode === 'ultimate') {
        nodes('resonance', ['answer', 'encore']);
        nodes('subtlety', ['wave_shock', 'cloud_break', 'refill']);
        placeBarrierInstance(battle.unit('t5'), { id: 'test.shield', kind: 'test.shield', name: '护盾', current: 100,
          remainingRounds: 3, sourceId: 't5', appliedRound: 1 });
        battle.hooks.on('afterDown', ({ target }) => {
          if (target?.id === 't0') battle.unit('t1').attrs.speed = 10_000;
        });
      }
      if (mode === 'fullShield') placeBarrierInstance(target, { id: 'test.shield', kind: 'test.shield', name: '护盾', current: 100_000,
        remainingRounds: 3, sourceId: 't0', appliedRound: 1 });
      if (mode === 'guard') battle.applyStatus('t0', 'test.guard', 3);
      const timeline = startReplayTimeline(battle.state, input.statusDefs, battle.log().length - 1);
      for (const unit of battle.state.units) battle.submit(unit.id, unit.id === 's' ? cast(skill) : { type: 'defend' });
      const collector = replayRound(timeline, battle.state, input.statusDefs, battle.log().length - 1);
      battle.lockAndResolve(collector.capture);
      const snapshot = battle.snapshot();
      collector.finish(snapshot, battle.log().length - 1);
      expect(replaySeeker(timeline)(timeline.frames.length).units).toEqual(combatV6Units(snapshot, input.statusDefs));
      if (mode === 'resonate' || mode === 'ultimate') {
        expect(spellDamage(battle).slice(1).map(event => 'targetId' in event ? event.targetId : undefined))
          .toEqual(mode === 'ultimate' ? ['t5', 't4', 't3', 't2', 't1'] : ['t5', 't4', 't3', 't2']);
      }
      if (mode === 'pierce' || mode === 'followSave') {
        expect(spellDamage(battle)).toHaveLength(mode === 'pierce' ? 3 : 2);
      }
      if (mode === 'hold') expect(chime(battle).current).toBe(6);
      // The pre-migration state had no separate per-stack attribute snapshot.
      const units = snapshot.units.map(unit => ({
        ...unit, skillOverrides: {},
        effectInstances: unit.effectInstances.map(entry => {
          if (!('status' in entry)) return entry;
          const { stackAttrMods: _stackAttrMods, ...status } = entry.status;
          return { ...entry, status };
        }),
      }));
      return [mode, hash({ ...snapshot, units }), hash(battle.log()), hash(timeline)];
    });
    expect(summaries).toMatchInlineSnapshot(`
      [
        [
          "chorus",
          "141a73d37cd87d869b89162e44d3c177525cf7c9e8f40f7650deeed19d2bec8f",
          "9e90825074b297e4014a27d051bce44075b052b5bdd0fdd74013d12f97dfe82a",
          "79d4fe0a96c6171614ebdebeb23cef4041a5b7fe2524cf497e330abad67f8c99",
        ],
        [
          "answer",
          "a1e57e3734e96ad1667df277bcc01ef5c57f0c8e2400f0d7167db6be824fb926",
          "ff62f4352d24681a3e048186ce01b8dd3580a98bddcab47f0aabb10cdcf1e187",
          "00dfe239b44762bdee72ae480126c33e75cedc4ac8f034ee4d0108f828e0d8f9",
        ],
        [
          "hold",
          "30c34c4ac4ea8a56087b7c5f2724cd822ce3f6d6394675afa3788a5420d93c81",
          "16bd201e085f333801efe818f5c6715f1f1cdbfe0976a1bada0f54273b1c8775",
          "243a92a5fa7b38566be191235c5cc3891c6f05ec680bf91aaa1c54a8ed98f13a",
        ],
        [
          "pierce",
          "62ee15f747962d7bc4b5cba3fbef8d81f4dd49e3309a5eefcbdcc77466c259e4",
          "9f67463b22799bad96f6344c43f7755b47060476c5259036711eb95b4b4b5e1c",
          "daeb8959e0883bc06b1f4fe60c781419d108aa36187cbe9004ad6e1b989aa40a",
        ],
        [
          "followSave",
          "75ccc463babbf065b920f9508342c797f26a075f1dbf39d37a15375d030e4e3b",
          "30279041ee204433a2fc64c37df0bdcc71a29a41480e890452b7d1e98663440f",
          "66dc8aedd9719df3d8b497a4c4cebe3295d3bb41977c376662d519370a055b65",
        ],
        [
          "resonate",
          "59356525d2e34e25b0a157438fc1023ece83fcd8091b32802e35c7895f673baa",
          "53de1111221c365be93f407a6447a25945351a916515a40c5d065c67a093c7d0",
          "cb5d7e076dc426ca1aaac1420895a865d5cb0e017b1ef23a6c291943c2f0b4d4",
        ],
        [
          "ultimate",
          "11b3ac1d9286ddf114c55da6db9543d292012688733bd4e9bf8bc0f0efe40c4a",
          "3be0bbcb2257c0a98294f18fa9000dffd80ce9076498c95edb7ae16f82b44a29",
          "bc6358c59c54fd07d4b0411ee2eaf3f3f192fa3cfdcc9b13ade84dedf4510b13",
        ],
        [
          "fullShield",
          "28e05c8180153b07a0529a5c8942dc8317ea2a4c0f9e62fd00c7357be10a1f2b",
          "3be8ea3a166bdffb044d38a098e34b1737934a0a54bf5aecec5e677ffc60ff64",
          "c1426a467da31c9f7b80a5ae20bd1a1ce2933128d7e384b8de0c3702277067e5",
        ],
        [
          "guard",
          "9bf53c26fc14ab768b5d4cf8de44a4b03e82140e4e5d95446e072e3c377f9551",
          "d22f1bceece1e447fda86111be5e58763bf8ee96c24a2aff2cf5631c4f38fcfd",
          "e067861b10603a1ae51c243f0fd14cbfa6ff848ce0f071a2081c3f7defecfb11",
        ],
      ]
    `);
  });

  it('同种子保留入场窍息和正音在倒地、死亡与复活后的变更顺序', () => {
    const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
    const defeat: SkillDef = { id: 'test.defeat', name: '击倒', tags: ['spell'], targeting: { side: 'enemy' },
      effects: [{ type: 'strike', kind: 'fixed', power: 20_000 }] };
    const recovery: SkillDef = { id: 'test.revive', name: '苏生', tags: ['spell'], targeting: { side: 'ally', includeDowned: true },
      effects: [{ type: 'revive', hp: 1000 }] };
    const summaries = ['solo', 'return', 'death'].map(mode => {
      const { input } = setup('subtlety', ['3.3'], { seed: 43, secondMusician: mode === 'return' });
      input.skills!.push(defeat, recovery);
      input.units[0].skills = [...input.units[0].skills!, recovery.id];
      input.units[0].passives = [...input.units[0].passives!, 'wanqiao.passive.subtlety.entry'];
      input.units.find(unit => unit.id === 't0')!.skills = [defeat.id];
      if (mode === 'return') input.units[1].passives = [...input.units[1].passives!, 'wanqiao.passive.subtlety.entry'];
      if (mode === 'death') input.ruleset = { ...input.ruleset, hpZeroOutcome: unit => unit.id === 's'
        ? 'dead' : daoyouRulesetV6.hpZeroOutcome(unit) };
      const battle = createBattle(input);
      const timeline = startReplayTimeline(battle.state, input.statusDefs, battle.log().length - 1);
      const play = (commands: Record<string, Command> = {}) => {
        for (const unit of battle.state.units) {
          if (unit.flags.dead || unit.flags.downed) continue;
          battle.submit(unit.id, commands[unit.id] ?? { type: 'defend' });
        }
        const trace = replayRound(timeline, battle.state, input.statusDefs, battle.log().length - 1);
        battle.lockAndResolve(trace.capture);
        trace.finish(battle.snapshot(), battle.log().length - 1);
      };
      expect(chime(battle).current).toBe(3);
      expect(Boolean(active(battle, 's', statusId.ClearTone))).toBe(mode !== 'return');
      if (mode === 'return') {
        expect(chime(battle, 'a').current).toBe(3);
        play({ t0: cast(defeat.id, ['a']) });
        expect(active(battle, 's', statusId.ClearTone)?.attrMods.sealResist).toBe(63);
        play({ s: cast(recovery.id, ['a']) });
        expect(active(battle, 's', statusId.ClearTone)).toBeUndefined();
      } else if (mode === 'death') {
        play({ t0: cast(defeat.id, ['s']) });
        expect(battle.log().find(event => event.type === 'statusRemoved' && event.statusId === statusId.ClearTone))
          .toMatchObject({ unitId: 's', reason: 'consumed' });
      } else play();
      const snapshot = battle.snapshot();
      expect(replaySeeker(timeline)(timeline.frames.length).units).toEqual(combatV6Units(snapshot, input.statusDefs));
      return [mode, hash(battle.log()), hash(timeline), snapshot.rngState];
    });
    expect(summaries).toMatchInlineSnapshot(`
      [
        [
          "solo",
          "99d630dfebe997384bdca943cc6eb456b207ff6685c452caf6e3d02a52a6bd91",
          "b99fe9af7efc3222126218ac0d073f315c328cfa57ee55bc2cf25e9dd426cc85",
          43,
        ],
        [
          "return",
          "2d07d317487d6ab39c4df591d0af0c6330a495fd50fa85ff149a8f54700b7d1c",
          "98a44adfaa8948137779562e3bf3d802c0ef43e5dd31ef1ab677edd09a1806af",
          1831565856,
        ],
        [
          "death",
          "058745d89c681a697bf39d9869a888f0eb986e709e1c4bbb1f5a4cf0934016d8",
          "64ca4019df0224fa450967f0f67e01f52282fd010eac02f17bb87cfbfdfc9848",
          43,
        ],
      ]
    `);
  });

  it('正常积息和增益产息共用聚声门槛，并保留本场回响成长', () => {
    roll();
    for (const level of [69, 70]) {
      const battle = createBattle(setup('resonance', ['1.1'], { breathLevel: level }).input);
      expect(chime(battle).current).toBe(3);
      round(battle, { s: cast(skillId.Harmony, []) });
      expect(chime(battle).current).toBe(level === 69 ? 3 : 4);
      expect(effectiveAttrs(battle.unit('s')).magicAtk).toBe(1000 + Math.floor(level * 1.2));
      round(battle, { s: cast(skillId.Chorus) });
      round(battle, { s: cast(skillId.Pierce) });
      expect(chime(battle).current).toBe(7);
      expect(active(battle, 's', statusId.Echo)?.stacks).toBe(1);
      expect(option(battle, skillId.Chorus).preselectionReasons).toContain('wanqiao-gathered');
      expect(option(battle, skillId.Resonate).canExecuteNow).toBe(true);
      const rage = battle.unit('s').resources.find(r => r.id === DAO_RAGE_RESOURCE.id)!;
      rage.current = 129;
      expect(option(battle, skillId.Ultimate)).toMatchObject({
        canPreselect: false, canExecuteNow: false,
        preselectionReasons: ['resource-requirement:combat.resource.rage'],
      });
      rage.current = 130;
      expect(option(battle, skillId.Ultimate).canPreselect).toBe(true);
      round(battle, { s: cast(skillId.Resonate) });
      expect(active(battle, 's', statusId.Gathered)).toBeUndefined();
      expect(chime(battle).current).toBe(0);
      expect(battle.unit('s').flags.skipNextAction).toBe(true);
      round(battle);
      expect(battle.unit('s').flags.skipNextAction).toBe(false);
      expect(active(battle, 's', statusId.Recovery)).toBeUndefined();
      expect(active(battle, 's', statusId.Echo)?.stacks).toBe(1);
    }
  });

  it('万壑生潮只在有余量且够额外法力时判第五目标，并以实际人数计费', () => {
    roll(0.50, 0.75);
    for (const [mp, targets, proc] of [[159, 0, false], [160, 4, false], [199, 4, false], [200, 5, true]] as const) {
      const { input } = setup('resonance', ['1.3', '7.2']);
      input.units[0].attrs.mp = mp;
      const battle = createBattle(input);
      expect(option(battle, skillId.Chorus).costs.mpRange).toEqual([160, 200]);
      expect(option(battle, skillId.Chorus).canExecuteNow).toBe(mp >= 160);
      expect(option(battle, skillId.Chorus).canPreselect).toBe(mp >= 160);
      round(battle, { s: cast(skillId.Chorus, ['t4']) });
      expect(spellDamage(battle)).toHaveLength(targets);
      expect(battle.unit('s').attrs.mp).toBe(mp - 40 * targets);
      expect(battle.log().some(e => e.type === 'chanceResolved' && e.branchId === skillId.Chorus + '.extra_targets')).toBe(proc);
      if (targets) {
        expect(spellDamage(battle)[0]).toMatchObject({ targetId: 't4', amount: 839 });
        expect(chime(battle).current).toBe(1);
      }
    }
  });

  it('以血催潮气血须高于全额报价，舍血封顶并按实际消耗增法攻', () => {
    roll();
    const { input } = setup('subtlety', ['5.2']);
    const battle = createBattle(input);
    const source = battle.unit('s');
    const quote = option(battle, skillId.Refill).costs.hp;
    expect(quote).toBe(5000);
    source.attrs.hp = quote;
    expect(option(battle, skillId.Refill).preselectionReasons).toContain('hp-requirement');
    source.attrs.hp = quote + 1;
    round(battle, { s: cast(skillId.Refill, []) });
    expect(source.attrs.hp).toBe(1);
    expect(chime(battle).current).toBe(7);
    expect(readMemory(source, 'wanqiao_blood_attack')).toBe(125);
  });

  it('飞流吟和朔风斩采用双方常驻面板快照，状态可共存且排除自身目标', () => {
    roll();
    const battle = createBattle(setup('resonance', ['3.3'], { secondMusician: true }).input);
    expect(option(battle, skillId.Flow).selectableTargetIds).toEqual(['a']);
    round(battle, { s: cast(skillId.Flow, ['a']), a: cast(skillId.Flow, ['s']) });
    expect(active(battle, 's', statusId.FlowAlly)?.attrMods.speed).toBe(80);
    expect(active(battle, 'a', statusId.FlowAlly)?.attrMods.speed).toBe(80);
    expect(active(battle, 's', statusId.FlowSelf)?.attrMods.magicAtk).toBe(198);
    expect(chime(battle).current).toBe(1);
    round(battle, { s: cast(skillId.Wind, ['a']) });
    expect(active(battle, 'a', statusId.WindAlly)?.attrMods.physicalAtk).toBe(132);
    expect(active(battle, 's', statusId.WindSelf)?.attrMods.magicAtk).toBe(132);
    expect(active(battle, 's', statusId.FlowSelf)).toBeDefined();
  });

  it('相答由两项满息神通触发，调息后只强化下一次万壑生潮', () => {
    roll();
    const positions = ['1.3', '2.2'];
    const ordinary = createBattle(setup('resonance', positions).input);
    round(ordinary, { s: cast(skillId.Pierce) });
    const ordinaryCursor = ordinary.log().length;
    round(ordinary, { s: cast(skillId.Chorus) });
    expect(spellDamage(ordinary, ordinaryCursor)[0]).toMatchObject({ amount: 883 });

    for (const skill of [skillId.Resonate, skillId.Ultimate]) {
      const battle = createBattle(setup('resonance', positions).input);
      battle.unit('t0').attrs.magicDef = 800;
      chime(battle).current = 7;
      round(battle, { s: cast(skill) });
      round(battle);
      const first = battle.log().length;
      round(battle, { s: cast(skillId.Chorus) });
      expect(spellDamage(battle, first)).toMatchObject([
        { amount: 920 }, { amount: 964 }, { amount: 964 }, { amount: 964 },
      ]);
      const second = battle.log().length;
      round(battle, { s: cast(skillId.Chorus) });
      expect(spellDamage(battle, second)[1]).toMatchObject({ amount: 883 });
    }
  });

  it('涧回对一次万壑生潮的多次击败只判一次，且保留更长的共潮生', () => {
    const scenarios = [
      { learned: true, kills: true, succeeds: true, alreadyBuffed: false },
      { learned: true, kills: true, succeeds: false, alreadyBuffed: false },
      { learned: true, kills: false, succeeds: true, alreadyBuffed: false },
      { learned: false, kills: true, succeeds: true, alreadyBuffed: false },
      { learned: true, kills: true, succeeds: true, alreadyBuffed: true },
    ];
    for (const { learned, kills, succeeds, alreadyBuffed } of scenarios) {
      roll(...(succeeds ? [0.10] : []));
      const { input } = setup('subtlety', ['1.2', '2.3'], { breathLevel: learned ? 70 : 19 });
      if (kills) for (const enemy of input.units.slice(2, 4)) enemy.attrs.hp = 1;
      const battle = createBattle(input);
      if (alreadyBuffed) round(battle, { s: cast(skillId.Harmony, []) });
      const cursor = battle.log().length;
      round(battle, { s: cast(skillId.Chorus) });
      const triggers = battle.log().slice(cursor).filter(e => e.type === 'chanceResolved' && e.branchId === 'wanqiao.return_line');
      expect(triggers).toHaveLength(learned && kills ? 1 : 0);
      const buff = active(battle, 's', statusId.Harmony);
      expect(buff?.remainingRounds).toBe(alreadyBuffed ? 5 : learned && kills && succeeds ? 2 : undefined);
      expect(chime(battle).current).toBe(alreadyBuffed ? 3 : 1);
      if (learned && kills && succeeds && !alreadyBuffed) {
        expect(buff?.attrMods.magicAtk).toBe(84);
        round(battle, { s: cast(skillId.Pierce, ['t2']) });
        expect(chime(battle).current).toBe(3);
      }
    }
  });

  it('断弦只对非人物提高 8% 伤害，直接击败仍可额外回息', () => {
    roll(0.12);
    for (const [kind, amount] of [['npc', 1391], ['pet', 1391], ['player', 1288]] as const) {
      const { input } = setup('subtlety', ['1.2', '2.1']);
      const target = input.units.find(unit => unit.id === 't0')!;
      target.kind = kind;
      target.attrs.hp = 1;
      const battle = createBattle(input);
      round(battle, { s: cast(skillId.Pierce) });
      expect(spellDamage(battle)[0]).toMatchObject({ amount });
      expect(chime(battle).current).toBe(2);
    }
  });

  it('空谷蓄力和正音以整数比例取整', () => {
    roll();
    const harmony = createBattle(setup('resonance', ['5.3'], { breathLevel: 150 }).input);
    round(harmony, { s: cast(skillId.Harmony, []) });
    expect(active(harmony, 's', statusId.Harmony)?.attrMods.magicAtk).toBe(207);

    const clearTone = createBattle(setup('subtlety', ['3.3']).input);
    expect(active(clearTone, 's', statusId.ClearTone)?.attrMods.sealResist).toBe(63);
  });

  it('满息首击扣盾后才求溢伤，鲲翻沧海第一次只溢向最快四人', () => {
    roll();
    const { input } = setup();
    input.units.find(u => u.id === 't0')!.attrs.hp = 600;
    const ragePassive = createDaoRageGainPassive(1);
    const recipient = input.units.find(u => u.id === 't5')!;
    recipient.passives = [ragePassive.id];
    recipient.resources = [{ ...DAO_RAGE_RESOURCE, current: 0 }];
    recipient.attrs.hp = recipient.attrs.maxHp = 3000;
    input.skills.push(ragePassive);
    const battle = createBattle(input);
    round(battle, { s: cast(skillId.Refill, []) });
    placeBarrierInstance(battle.unit('t0'), {
      id: 'test-shield', kind: 'test-shield', name: '护盾', current: 1000,
      remainingRounds: 3, sourceId: 't0', appliedRound: 1,
    });
    const cursor = battle.log().length;
    round(battle, { s: cast(skillId.Resonate) });
    expect(spellDamage(battle, cursor)).toMatchObject([
      { targetId: 't0', amount: 1185, hpAfter: 0 },
      ...['t5','t4','t3','t2'].map(targetId => ({ targetId, amount: 585 })),
    ]);
    expect(battle.unit('t1').attrs.hp).toBe(100000);
    expect(battle.unit('t5').resources.find(r => r.id === DAO_RAGE_RESOURCE.id)?.current).toBe(19);
  });

  it('两项满息神通先给副目标独立结算法术减伤，再扣副目标护盾', () => {
    roll();
    const spellWard = { id: 'test.ward', kind: 'test.ward', name: '法术减伤', damageTakenSpell: 0.8 };
    const passive: SkillDef = {
      id: 'test.derivedWard', name: '派生减伤', tags: ['passive'], targeting: { side: 'self' }, effects: [],
      modifiers: [{ when: { requireKind: 'spell', damageOrigins: ['hook-derived'] },
        damageTakenBonus: -0.25, allDamageTakenBonus: -0.20 }],
    };
    for (const [skill, primaryHp, base, spellReduced, shielded] of [
      [skillId.Resonate, 1131, 1000, 800, 280], [skillId.Ultimate, 1723, 1250, 1000, 400],
    ] as const) {
      const { input } = setup();
      input.units.find(u => u.id === 't0')!.attrs.hp = primaryHp;
      input.units.find(u => u.id === 't5')!.passives = [passive.id];
      input.skills.push(passive);
      input.statusDefs.push(spellWard);
      const battle = createBattle(input);
      chime(battle).current = 7;
      battle.applyStatus('t5', spellWard.id, 3);
      battle.applyStatus('t4', spellWard.id, 3);
      for (const [id, current] of [['t5', 200], ['t2', 5000]] as const) {
        placeBarrierInstance(battle.unit(id), { id: 'test-shield', kind: 'test-shield', name: '护盾',
          current, remainingRounds: 3, sourceId: id, appliedRound: 1 });
      }
      round(battle, { s: cast(skill) });
      expect(spellDamage(battle)).toMatchObject([
        { targetId: 't0', amount: primaryHp + 1000, hpAfter: 0 },
        { targetId: 't5', amount: shielded },
        { targetId: 't4', amount: spellReduced },
        { targetId: 't3', amount: base },
        ...(skill === skillId.Ultimate ? [{ targetId: 't1', amount: base }] : []),
      ]);
      expect(barriersOf(battle.unit('t2'))[0].current).toBe(5000 - base);
    }
  });

  it('恰好击败或即时免死均无溢伤，绝技则消耗战意并触发一啸穿云', () => {
    roll(0.20);
    for (const mode of ['exact', 'save', 'ultimate']) {
      const { input } = setup('subtlety', ['5.1', '7.2']);
      input.units.find(u => u.id === 't0')!.attrs.hp = mode === 'exact' ? 2185 : 600;
      const battle = createBattle(input);
      if (mode === 'save') battle.hooks.on('onFatal', ({ target }) => { if (target?.id === 't0') target.attrs.hp = 1; });
      round(battle, { s: cast(skillId.Refill, []) });
      const cursor = battle.log().length;
      round(battle, { s: cast(mode === 'ultimate' ? skillId.Ultimate : skillId.Resonate) });
      const damage = spellDamage(battle, cursor);
      expect(damage).toHaveLength(mode === 'ultimate' ? 6 : 1);
      expect(battle.unit('s').flags.skipNextAction).not.toBe(true);
      if (mode === 'ultimate') {
        expect(damage.slice(1)).toMatchObject(Array(5).fill({ amount: 3265 }));
        expect(battle.unit('s').resources.find(r => r.id === 'combat.resource.rage')?.current).toBe(0);
      }
    }
  });

  it('裂云追击至多两次且只蓄一次，潮止六声不会短暂进入聚声', () => {
    roll();
    const { input } = setup('subtlety', ['5.1', '6.1']);
    for (const [id, hp] of [['t0', 100], ['t1', 200], ['t2', 250]] as const)
      input.units.find(u => u.id === id)!.attrs.hp = hp;
    const followUp = createBattle(input);
    round(followUp, { s: cast(skillId.Pierce) });
    expect(spellDamage(followUp)).toMatchObject([
      { targetId: 't0', amount: 1288 }, { targetId: 't1', amount: 515 }, { targetId: 't2', amount: 257 },
    ]);
    expect(chime(followUp).current).toBe(1);
    expect(active(followUp, 's', statusId.Accumulated)?.stacks).toBe(1);

    const hold = createBattle(setup('resonance', ['6.1']).input);
    chime(hold).current = 6;
    hold.unit('t0').attrs.hp = 1;
    round(hold, { s: cast(skillId.Chorus) });
    expect(chime(hold).current).toBe(6);
    expect(active(hold, 's', statusId.Echo)).toBeUndefined();
  });
});
