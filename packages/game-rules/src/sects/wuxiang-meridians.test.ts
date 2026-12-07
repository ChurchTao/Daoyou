import { afterEach, describe, expect, it, vi } from 'vitest';
import { createEmptySectCombatProgressV6 } from './build-state.js';
import { createBattle, restoreBattle } from '@daoyou/combat-core/session';
import { SeededRng } from '@daoyou/combat-core/rng';
import { type Command, type CreateBattleInput } from '@daoyou/combat-core/types';
import { DAO_EQUIPMENT_ARTS_V1 } from '@daoyou/game-content/equipment/special';
import { createDaoyouRuleset } from '../combat/daoyou/index.js';
import { COMBAT_V6_CHARACTER_BUILD_VERSIONS as versions } from '@daoyou/game-domain/combat';
import { compileSectDefinitionV6 } from './compiler.js';
import { WUXIANG_V6_DEFINITION as definition } from '@daoyou/game-content/sects/wuxiang';
import { YOUDU_COMBAT } from '@daoyou/game-content/authoring/sects';

const S = (x: string) => `wuxiang.skill.${x}`;
const T = (x: string) => `wuxiang.status.${x}`;
const skill = (x: string, target = 't'): Command => ({
  type: 'skill',
  skillId: S(x),
  targets: [target],
});
function setup(pathName = 'wrath', nodes: string[] = [], pvp = true) {
  const path = definition.paths.find(
    (p) => p.id === `wuxiang.path.${pathName}`,
  )!;
  const selected = nodes.map((id) =>
    path.nodes.find((n) => n.id.endsWith('.' + id))!,
  );
  const last = Math.max(0, ...selected.map((n) => n.layer));
  const chain = Array.from(
    { length: last },
    (_, i) =>
      selected.find((n) => n.layer === i + 1) ??
      path.nodes.find(
        (n) =>
          n.layer === i + 1 &&
          n.slot ===
            (i === 0
              ? selected.find((n) => n.layer === 2)?.slot === 1
                ? 1
                : 3
              : 2),
      )!,
  );
  const progress = createEmptySectCombatProgressV6(
    'wuxiang',
    path.id,
    Object.fromEntries(definition.methods.map((m) => [m.id, 180])),
  );
  progress.meridianDepth = 7;
  progress.meridianLoadouts.find((l) => l.pathId === path.id)!.nodeIds =
    chain.map((n) => n.id);
  const result = compileSectDefinitionV6({
    definition,
    progress,
    characterLevel: 180,
  });
  if (
    !result.ok ||
    result.projection.diagnostics.some(
      (d) => d.code === 'MERIDIAN_CONNECTION_INCOMPLETE',
    )
  )
    throw new Error(JSON.stringify(result));
  const p = result.projection;
  const attrs = {
    hp: 100000,
    maxHp: 100000,
    mp: 100000,
    maxMp: 100000,
    speed: 1000,
    physicalAtk: 1000,
    physicalDef: 300,
    healPower: 100,
    critRate: 0,
  };
  const input: CreateBattleInput = {
    seed: 19,
    versions,
    ruleset: createDaoyouRuleset({
      formulas: {
        physicalHitChance: () => 1,
        fluctuationMin: 1,
        fluctuationMax: 1,
        physicalFluctuationMin: 1,
        physicalFluctuationMax: 1,
      },
    }),
    skills: [...p.skills, ...DAO_EQUIPMENT_ARTS_V1.map((a) => a.skill)],
    statusDefs: [...p.statusDefs, ...YOUDU_COMBAT.statuses],
    units: [
      {
        id: 's',
        name: '无相',
        side: 0,
        kind: 'player',
        level: 180,
        attrs,
        tags: p.unitTags,
        skills: p.activeSkillIds,
        passives: p.passiveSkillIds,
        skillLevels: p.skillLevels,
        skillOverrides: p.skillOverrides,
        resources: [
          ...p.resources,
          { id: 'combat.resource.rage', name: '战意', current: 150, max: 150 },
        ],
      },
      ...['a', 'a1', 'a2', 'a3', 'a4'].map((id, i) => ({
        id,
        name: '队友',
        side: 0 as const,
        kind: 'player' as const,
        level: 180,
        attrs: { ...attrs, speed: 500 - i },
      })),
      ...['t', 't1', 't2', 't3', 't4', 't5'].map((id, i) => ({
        id,
        name: '对手',
        side: 1 as const,
        kind: pvp ? ('player' as const) : ('npc' as const),
        level: 180,
        attrs: { ...attrs, speed: 10 - i },
      })),
    ],
  };
  return { b: createBattle(input), input, p };
}
type Battle = ReturnType<typeof setup>['b'];
function round(b: Battle, commands: Record<string, Command> = {}) {
  for (const u of b.state.units)
    if (!u.flags.downed && !u.flags.dead && !u.flags.benched)
      b.submit(u.id, commands[u.id] ?? { type: 'defend' });
  b.lockAndResolve();
}
const form = (b: Battle) =>
  b.unit('s').statuses.find((s) => s.kind === 'wuxiang.form');
const thought = (b: Battle, name: string) =>
  b.unit('s').resources.find((r) => r.id === 'wuxiang.resource.' + name)!;
const damage = (b: Battle) =>
  b
    .log()
    .flatMap((e) =>
      e.type === 'damage' && e.sourceId === 's' ? [e.amount] : [],
    );
const heal = (b: Battle, id: string) =>
  b
    .log()
    .flatMap((e) =>
      e.type === 'heal' && e.sourceId === 's' && e.targetId === id
        ? [e.amount]
        : [],
    );
function enter(b: Battle, fierce: number) {
  thought(b, 'fierce').current = fierce;
  thought(b, 'still').current = 3 - fierce;
  round(b);
}
afterEach(() => vi.restoreAllMocks());

describe('无相化相循环与经脉结算', () => {
  it('四种念头构成的法相时长与快照一致', () => {
    for (const [a, duration, name] of [
      [3, 3, 'demon'],
      [2, 4, 'demon'],
      [1, 5, 'buddha'],
      [0, 8, 'buddha'],
    ] as const) {
      const { b, input } = setup();
      enter(b, a);
      expect(form(b)).toMatchObject({ id: T(name), remainingRounds: duration });
      const copy = restoreBattle(input, b.snapshot(), [...b.log()]);
      round(b);
      round(copy);
      expect(copy.snapshot()).toEqual(b.snapshot());
      for (let i = 1; i < duration; i++) round(b);
      expect(form(b)).toBeUndefined();
      expect(b.unit('s').combatFacts?.['wuxiang_done' + a]).toBe(1);
      expect(thought(b, 'fierce').current + thought(b, 'still').current).toBe(
        0,
      );
    }
  });
  it('回转交换构成，念转相生补多数一念；显相时禁止回转且不扣费', () => {
    const b = setup('wrath', ['5.3']).b;
    thought(b, 'still').current = 2;
    round(b, { s: skill('turn', 's') });
    expect(form(b)?.id).toBe(T('demon'));
    const mp = b.unit('s').attrs.mp;
    round(b, { s: skill('turn', 's') });
    expect(b.unit('s').attrs.mp).toBe(mp);
  });
  it('破绽归属隔离，命中护盾也消耗；同招新破绽不会立刻击破', () => {
    const b = setup('wrath', ['2.1']).b;
    b.applyStatus('t', T('breach'), 5, 'a');
    vi.spyOn(SeededRng.prototype, 'chance').mockImplementation((p) => p > 0);
    round(b, { s: skill('strike') });
    expect(
      b.unit('t').statuses.filter((s) => s.kind === 'wuxiang.breach'),
    ).toHaveLength(2);
    b.unit('t').barriers.push({
      id: 'shield',
      name: '盾',
      kind: 'shield',
      current: 50000,
      max: 50000,
      remainingRounds: 5,
      appliedRound: b.state.round,
    });
    round(b, { s: skill('strike') });
    expect(
      b
        .unit('t')
        .statuses.filter((s) => s.kind === 'wuxiang.breach')
        .map((s) => s.sourceId),
    ).toEqual(['a']);
  });
  it('解缚逐次扣30战意，拘灵未解除不复活，基础复活不越过拘灵', () => {
    const b = setup('compassion', ['6.3']).b;
    b.unit('a').attrs.hp = 0;
    b.unit('a').flags.downed = true;
    b.applyStatus('a', 'youdu.status.soul_seal', 2, 't');
    round(b, { s: skill('unbind', 'a') });
    expect(b.unit('a').flags.downed).toBe(true);
    expect(
      b.unit('s').resources.find((r) => r.id === 'combat.resource.rage')
        ?.current,
    ).toBe(120);
    round(b, { s: skill('unbind', 'a') });
    expect(b.unit('a').flags.downed).toBe(false);
    expect(
      b.unit('s').resources.find((r) => r.id === 'combat.resource.rage')
        ?.current,
    ).toBe(90);
    expect(b.unit('s').skills).not.toContain(S('revive'));
    const base = setup('compassion').b;
    base.unit('a').attrs.hp = 0;
    base.unit('a').flags.downed = true;
    base.applyStatus('a', 'youdu.status.soul_seal', 3, 't');
    round(base, { s: skill('revive', 'a') });
    expect(base.unit('a').flags.downed).toBe(true);
    const short = setup('compassion', ['6.3']).b;
    short.unit('a').attrs.hp = 0;
    short.unit('a').flags.downed = true;
    short.applyStatus('a', 'youdu.status.soul_seal', 3, 't');
    short
      .unit('s')
      .resources.find((r) => r.id === 'combat.resource.rage')!.current = 29;
    const mp = short.unit('s').attrs.mp;
    round(short, { s: skill('unbind', 'a') });
    expect(short.unit('s').attrs.mp).toBe(mp);
    expect(
      short.unit('a').statuses.find((s) => s.kind === 'youdu.soul_seal')
        ?.remainingRounds,
    ).toBe(3);
  });
  it('三寂护命只救致死瞬间，法相破损不留念、不计圆融；锻铁放开构成', () => {
    for (const [nodes, fierce] of [
      [[], 0],
      [['3.3'], 3],
    ] as [string[], number][]) {
      const b = setup('wrath', nodes).b;
      enter(b, fierce);
      b.unit('s').attrs.hp = 1;
      round(b, { t: { type: 'attack', target: 's' } });
      expect(b.unit('s').flags.downed).toBe(false);
      expect(b.unit('s').attrs.hp).toBeGreaterThan(1);
      expect(form(b)).toBeUndefined();
      expect(b.unit('s').combatFacts?.['wuxiang_done' + fierce] ?? 0).toBe(0);
    }
    const b = setup().b;
    enter(b, 3);
    b.unit('s').attrs.hp = 1;
    round(b, { t: { type: 'attack', target: 's' } });
    expect(b.unit('s').flags.downed).toBe(true);
    expect(form(b)).toBeUndefined();
  });
  it('净业只免疫实际驱散的异常并在回合末退相', () => {
    for (const mp of [0, 1000]) {
      const b = setup('compassion', ['7.2']).b;
      for (let i = 0; i < 4; i++) round(b);
      enter(b, 0);
      b.unit('s').attrs.mp = mp;
      const rage = b
        .unit('s')
        .resources.find((resource) => resource.id === 'combat.resource.rage')!;
      rage.current = 19;
      expect(
        b
          .queryCommands('s')
          .skills.find((entry) => entry.skillId === S('cleanse'))
          ?.canExecuteNow,
      ).toBe(false);
      rage.current = 20;
      const option = b
        .queryCommands('s')
        .skills.find((entry) => entry.skillId === S('cleanse'))!;
      expect(option.costs.mp).toBe(0);
      expect(option.canExecuteNow).toBe(true);
      b.applyStatus('a', 'youdu.status.poison', 3, 't');
      b.hooks.on('afterAction', (h) => {
        if (h.source?.id === 's') {
          b.applyStatus('a', 'youdu.status.poison', 3, 't');
          expect(
            b.unit('a').statuses.some((s) => s.id === 'youdu.status.poison'),
          ).toBe(false);
        }
      });
      round(b, { s: skill('cleanse', 'a') });
      expect(b.unit('s').attrs.mp).toBe(mp);
      expect(rage.current).toBe(0);
      expect(form(b)).toBeUndefined();
      b.applyStatus('a', 'youdu.status.poison', 3, 't');
      expect(
        b.unit('a').statuses.some((s) => s.id === 'youdu.status.poison'),
      ).toBe(true);
    }
  });
});

describe('无相经脉条件与代价', () => {
  it('本愿独立治疗保留施疗与受疗倍率', () => {
    for (const [outgoing, expected] of [
      [1.25, 230],
      [0.5, 92],
    ] as const) {
      const { input } = setup('compassion', ['2.1', '3.2']);
      input.statusDefs!.push(
        {
          id: 'review.outgoing',
          name: '施疗修正',
          kind: 'review.outgoing',
          healDealt: outgoing,
        },
        {
          id: 'review.incoming',
          name: '受疗修正',
          kind: 'review.incoming',
          healTaken: 0.8,
        },
      );
      const b = createBattle(input);
      b.unit('a').attrs.hp = 1000;
      round(b, { s: skill('vow', 'a') });
      enter(b, 0);
      b.applyStatus('s', 'review.outgoing', 3, 's');
      b.applyStatus('a', 'review.incoming', 3, 's');
      round(b, { s: skill('ward', 'a') });
      expect(heal(b, 'a')).toEqual([expected]);
    }
  });
  it('永动必须记录四种完整自然循环，之后仅三烈延时', () => {
    const b = setup('wrath', ['6.3']).b;
    for (const a of [0, 1, 2, 3]) {
      enter(b, a);
      const turns = form(b)!.remainingRounds;
      for (let i = 0; i < turns; i++) round(b);
    }
    expect(
      [0, 1, 2, 3].map((a) => b.unit('s').combatFacts?.['wuxiang_done' + a]),
    ).toEqual([1, 1, 1, 1]);
    enter(b, 3);
    expect(form(b)?.remainingRounds).toBe(6);
  });
  it('两式魔临共用初始冷却与未击倒退相规则', () => {
    for (const single of [true, false]) {
      const b = setup('wrath', ['7.2']).b;
      expect(b.unit('s').cooldowns?.[S('overload')]).toBe(3);
      round(b);
      enter(b, 3);
      vi.spyOn(SeededRng.prototype, 'chance').mockImplementation((p) =>
        p === 0.5 ? single : p >= 1,
      );
      const mp = b.unit('s').attrs.mp;
      expect(
        b
          .queryCommands('s')
          .skills.find((option) => option.skillId === S('overload'))?.costs.mp,
      ).toBe(240);
      round(b, { s: skill('overload') });
      expect(b.unit('s').attrs.mp).toBe(mp - (single ? 80 : 240));
      expect(damage(b)).toHaveLength(single ? 1 : 6);
      expect(form(b)).toBeUndefined();
      expect(b.unit('s').combatFacts?.wuxiang_done3 ?? 0).toBe(0);
    }
  });
});
