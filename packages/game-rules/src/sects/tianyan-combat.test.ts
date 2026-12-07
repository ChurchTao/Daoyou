import { createBattle, restoreBattle } from '@daoyou/combat-core/session';
import {
  type Command,
  type CreateBattleInput,
} from '@daoyou/combat-core/types';
import { effectiveAttrs, isStanding } from '@daoyou/combat-core/units';
import { TIANYAN_REACTIONS_V1 } from '@daoyou/game-content/authoring/sects';
import { TIANYAN_V6_DEFINITION as definition } from '@daoyou/game-content/sects/tianyan';
import { COMBAT_V6_CHARACTER_BUILD_VERSIONS as versions } from '@daoyou/game-domain/combat';
import { describe, expect, it } from 'vitest';
import { daoyouRulesetV6 } from '../combat/daoyou/index.js';
import { withCombatV6SkillPreviews } from '../combat/skill-previews.js';
import { createEmptySectCombatProgressV6 } from './build-state.js';
import { compileSectDefinitionV6 } from './compiler.js';
const S = (id: string) => 'tianyan.skill.' + id;
const T = (id: string) => 'tianyan.status.' + id;
const deterministicRuleset = {
  ...daoyouRulesetV6,
  formulas: {
    ...daoyouRulesetV6.formulas,
    spellHitChance: () => 1,
    physicalHitChance: () => 1,
    sealHitChance: () => 1,
    fluctuationMin: 1,
    fluctuationMax: 1,
    physicalFluctuationMin: 1,
    physicalFluctuationMax: 1,
  },
};
const cmd = (id: string, targets = ['t']): Command => ({
  type: 'skill',
  skillId: S(id),
  targets,
});
function setup(pathName = 'hetu', wanted: string[] = [], enemies = 6, elementalLevel = 180) {
  const path = definition.paths.find((p) => p.id.endsWith('.' + pathName))!;
  const picked = wanted.map((id) =>
    path.nodes.find((n) => n.id.endsWith('.' + id))!,
  );
  const depth = Math.max(0, ...picked.map((n) => n.layer));
  const nodes = Array.from(
    { length: depth },
    (_, i) =>
      picked.find((n) => n.layer === i + 1) ??
      path.nodes.find((n) => n.layer === i + 1 && n.slot === 2)!,
  );
  const progress = createEmptySectCombatProgressV6(
    'tianyan',
    path.id,
    Object.fromEntries(definition.methods.map((m) => [
      m.id,
      m.id === 'tianyan.method.canon' ? 180 : elementalLevel,
    ])),
  );
  progress.meridianDepth = 7;
  progress.meridianLoadouts.find((l) => l.pathId === path.id)!.nodeIds =
    nodes.map((n) => n.id);
  const result = compileSectDefinitionV6({
    definition,
    progress,
    characterLevel: 180,
  });
  if (!result.ok) throw new Error(JSON.stringify(result));
  const p = result.projection;
  for (const n of picked)
    if (!p.passiveSkillIds.includes(n.passives![0].definition.id))
      throw new Error('未连通: ' + n.id);
  const attrs = {
    hp: 10000,
    maxHp: 10000,
    mp: 10000,
    maxMp: 10000,
    magicAtk: 1000,
    magicDef: 300,
    physicalAtk: 1000,
    physicalDef: 300,
    speed: 1000,
    spellCritRate: 0,
    critRate: 0,
  };
  const input: CreateBattleInput = {
    seed: 12,
    versions,
    skills: p.skills,
    statusDefs: [
      ...p.statusDefs,
      { id: 'buff.a', name: '增益甲', kind: 'buff.a', category: 'buff' },
      { id: 'buff.b', name: '增益乙', kind: 'buff.b', category: 'buff' },
    ],
    ruleset: deterministicRuleset,
    units: [
      {
        id: 's',
        name: '天衍',
        side: 0,
        kind: 'player',
        level: 180,
        attrs,
        skills: p.activeSkillIds,
        passives: p.passiveSkillIds,
        skillLevels: p.skillLevels,
        skillOverrides: p.skillOverrides,
        resources: p.resources,
      },
      {
        id: 'a',
        name: '队友',
        side: 0,
        kind: 'player',
        level: 180,
        attrs: { ...attrs, speed: 300 },
      },
      ...Array.from({ length: enemies }, (_, i) => ({
        id: i ? 't' + i : 't',
        name: '敌人',
        side: 1 as const,
        kind: 'player' as const,
        level: 180,
        attrs: { ...attrs, speed: 100 - i },
      })),
    ],
  };
  return { b: createBattle(input), input, p };
}
type B = ReturnType<typeof setup>['b'];
function round(b: B, commands: Record<string, Command> = {}) {
  for (const u of b.state.units)
    if (isStanding(u)) b.submit(u.id, commands[u.id] ?? { type: 'defend' });
  b.lockAndResolve();
}
const st = (b: B, target: string, name: string) =>
  b.unit(target).statuses.find((s) => s.id === T(name));
const seal = (b: B, e: string) => b.applyStatus('s', T('mark.' + e), 1);
const damage = (b: B, target = 't') =>
  b
    .log()
    .filter(
      (e) => e.type === 'damage' && e.sourceId === 's' && e.targetId === target,
    )
    .reduce((n, e) => n + (e.type === 'damage' ? e.amount : 0), 0);
function preview(b: B, input: CreateBattleInput, id: string) {
  return withCombatV6SkillPreviews(
    b.state,
    input.skills!,
    input.statusDefs!,
    b.queryCommands('s'),
  ).skillPreviews![S(id)];
}
const elements = ['wood', 'fire', 'earth', 'metal', 'water'];
describe('天衍基础法术人数与法力', () => {
  it('木土法术按实际可选目标预检并扣蓝', () => {
    for (const spell of ['wood', 'earth']) {
      const { b } = setup('hetu', [], 3);
      b.unit('t1').flags.downed = true;
      seal(b, 'metal');
      b.unit('s').attrs.mp = 159;
      const option = b
        .queryCommands('s', 'preselect')
        .skills.find((option) => option.skillId === S(spell))!;
      expect(option.selectableTargetIds).toContain('t1'); // 可对本回合有机会复起的敌人预下指令
      expect(option.costs.mp).toBe(160);
      round(b, { s: cmd(spell) });
      expect(b.unit('s').attrs.mp).toBe(159);
      expect(st(b, 's', 'mark.metal')).toBeDefined();
      expect(b.log()).toContainEqual(
        expect.objectContaining({
          type: 'actionFailed',
          unitId: 's',
          reason: 'insufficient-mp',
        }),
      );
      const previousDamage = damage(b);
      b.unit('s').attrs.mp = 160;
      round(b, { s: cmd(spell) });
      expect(b.unit('s').attrs.mp).toBe(0);
      expect(damage(b, 't2')).toBeGreaterThan(0);
      expect(damage(b, 't2')).toBe(damage(b) - previousDamage);
      expect(damage(b, 't1')).toBe(0);
    }
  });
});

describe('五行初衍', () => {
  it('种子决定开场法印并在快照中保留后续变化', () => {
    for (const [seed, old, spell, reaction] of [
      [7, 'wood', 'fire', '燎原'],
      [12, 'fire', 'water', '蒸腾'],
      [6, 'earth', 'metal', '淬锋'],
      [1, 'metal', 'water', '凝露'],
      [4, 'water', 'wood', '滋荣'],
    ] as const) {
      const { input } = setup();
      input.seed = seed;
      const b = createBattle(input);
      const opening = b.unit('s').statuses.filter((s) => s.kind === T('mark'));
      expect(opening.map((s) => s.id)).toEqual([T('mark.' + old)]);
      const preview = withCombatV6SkillPreviews(
        b.state,
        input.skills!,
        input.statusDefs!,
        b.queryCommands('s'),
      );
      expect(preview.skillPreviews![S(spell)]).toMatchObject({
        currentMark: input.statusDefs!.find((s) => s.id === opening[0].id)!
          .name,
        reactionName: reaction,
      });
      expect(createBattle(input).snapshot()).toEqual(b.snapshot());
      round(b, { s: cmd(spell) });
      expect(b.log()).toContainEqual(
        expect.objectContaining({ type: 'mechanicTriggered', name: reaction }),
      );
      expect(
        b
          .unit('s')
          .statuses.filter((s) => s.kind === T('mark'))
          .map((s) => s.id),
      ).toEqual([T('mark.' + spell)]);
      const restored = restoreBattle(input, b.snapshot(), [...b.log()]);
      expect(restored.snapshot()).toEqual(b.snapshot());
      expect(restored.log()).toEqual(b.log());
    }
  });
});
describe('天衍自身法印与十种反应', () => {
  it('五行相生、相克和同印只触发对应反应', () => {
    for (const [old, next] of elements.flatMap((old) =>
      elements.map((next) => [old, next]),
    )) {
      const { b } = setup();
      seal(b, old);
      round(b, { s: cmd(next) });
      expect(
        b
          .unit('s')
          .statuses.filter((s) => s.kind === T('mark'))
          .map((s) => s.id),
      ).toEqual([T('mark.' + next)]);
      expect(b.unit('t').statuses.some((s) => s.kind === T('mark'))).toBe(
        false,
      );
      const expected = TIANYAN_REACTIONS_V1.filter(
        (r) => r.oldElement === old && r.newElement === next,
      ).map((r) => r.id);
      expect(
        b
          .log()
          .filter((e) => e.type === 'mechanicTriggered')
          .map((e) => (e.type === 'mechanicTriggered' ? e.mechanicId : '')),
      ).toEqual(expected);
    }
  });
  it('同印施法不反应，换目标继续；辅助、防御与施法失败保留法印', () => {
    const { b } = setup();
    seal(b, 'wood');
    round(b, { s: cmd('wood') });
    expect(b.log().some((e) => e.type === 'mechanicTriggered')).toBe(false);
    round(b, { s: cmd('ward', ['s']) });
    round(b);
    round(b, { s: cmd('clarity', ['a']) });
    expect(st(b, 's', 'mark.wood')).toBeDefined();
    b.unit('s').attrs.mp = 0;
    round(b, { s: cmd('water') });
    expect(st(b, 's', 'mark.wood')).toBeDefined();
    b.unit('s').attrs.mp = 10000;
    round(b, { s: cmd('fire', ['t3']) });
    const action = b
      .log()
      .filter((e) => e.type === 'actionStart' && e.unitId === 's')
      .at(-1);
    expect(
      action?.type === 'actionStart' &&
        action.command.type === 'skill' &&
        action.command.targets,
    ).toHaveLength(6);
    expect(st(b, 's', 'mark.fire')).toBeDefined();
  });
  it('法印不计时、不被驱散，倒地复活保留', () => {
    const { input } = setup();
    input.skills!.push(
      {
        id: 'kill',
        name: '击倒',
        tags: ['spell'],
        targeting: { side: 'enemy' },
        effects: [{ type: 'fixedHit', power: 50000 }],
      },
      {
        id: 'revive',
        name: '复活',
        tags: ['spell'],
        targeting: { side: 'ally', includeDowned: true },
        effects: [{ type: 'revive', hpRatio: 0.5 }],
      },
      {
        id: 'purge',
        name: '驱散',
        tags: ['spell'],
        targeting: { side: 'enemy' },
        effects: [{ type: 'dispel', categories: ['buff'] }],
      },
    );
    input.units[2].skills = ['kill', 'purge'];
    input.units[1].skills = ['revive'];
    const b = createBattle(input);
    seal(b, 'water');
    for (let i = 0; i < 5; i++) round(b);
    round(b, { t: { type: 'skill', skillId: 'purge', targets: ['s'] } });
    expect(st(b, 's', 'mark.water')).toBeDefined();
    round(b, { t: { type: 'skill', skillId: 'kill', targets: ['s'] } });
    expect(b.unit('s').flags.downed).toBe(true);
    expect(st(b, 's', 'mark.water')).toBeDefined();
    round(b, { a: { type: 'skill', skillId: 'revive', targets: ['s'] } });
    expect(st(b, 's', 'mark.water')).toBeDefined();
    round(b, { s: cmd('earth') });
    expect(st(b, 't', 'seal')).toBeDefined();
    expect(createBattle(input).unit('s').statuses.map(s => s.id)).toEqual([T('mark.fire')]);
  });
  it('截流走封印概率，留隙改为稳定削弱；净化不能解硬控', () => {
    const { input } = setup();
    input.ruleset = {
      ...deterministicRuleset,
      formulas: { ...deterministicRuleset.formulas, sealHitChance: () => 0 },
    };
    const b = createBattle(input);
    seal(b, 'water');
    round(b, { s: cmd('earth') });
    expect(st(b, 't', 'seal')).toBeUndefined();
    const { b: gap } = setup('luoshu', ['3.2']);
    seal(gap, 'water');
    round(gap, { s: cmd('earth') });
    expect(st(gap, 't', 'spell_dull')).toBeDefined();
    expect(st(gap, 't', 'seal')).toBeUndefined();
    b.applyStatus('a', T('seal'), 4);
    b.applyStatus('a', T('bind'), 4);
    round(b, { s: cmd('clarity', ['a']) });
    expect(st(b, 'a', 'bind')).toBeUndefined();
    expect(st(b, 'a', 'seal')).toBeDefined();
  });
});

describe('天衍七层经脉', () => {
  it('天人以开场印起步，归一当次和下一道五行法术均对整组目标忽视40%法防', () => {
    function battle(lastNode: string) {
      const { input } = setup('hetu', [lastNode], 3);
      input.seed = 7; // 开场木印
      const b = createBattle(input);
      for (const u of b.state.units.filter(u => u.side === 1)) u.attrs.hp = u.attrs.maxHp = 50000;
      return { b, input };
    }
    const { b, input } = battle('7.2');
    const { b: baseline } = battle('6.2');
    expect(preview(b, input, 'fire').effects).toContain('天人已点亮 木，本次施放后为 2/5 行。');
    for (const spell of ['fire', 'earth', 'metal']) {
      for (const session of [b, baseline]) round(session, { s: cmd(spell) });
      expect(damage(b)).toBe(damage(baseline));
    }
    const saved = b.snapshot();
    const finale = preview(b, input, 'water');
    expect(finale.reactionName).toBe('凝露＋混沌');
    expect(finale.effects).toContain('本次额外忽视 40% 法术防御。');
    expect(b.snapshot()).toEqual(saved);
    const restored = restoreBattle(input, saved, [...b.log()]);
    // A non-chaos cast against 60% of the original defense is the damage reference.
    for (const session of [baseline, b, restored]) {
      for (const u of session.state.units.filter(u => u.side === 1))
        u.attrs.magicDef = session === baseline ? 600 : 1000;
      session.unit('t').barriers.push({
        id: 'shield', kind: 'shield', name: '护盾', current: 6000,
        sourceId: 't', appliedRound: session.state.round, remainingRounds: 8,
      });
      round(session, { s: cmd('water') });
    }
    expect(restored.snapshot()).toEqual(b.snapshot());
    expect(b.unit('t').attrs.hp).toBe(saved.units.find(u => u.id === 't')!.attrs.hp);
    expect(b.unit('t').barriers[0].current).toBeLessThan(6000);
    expect(b.unit('t').barriers).toEqual(baseline.unit('t').barriers);
    for (const id of ['t1', 't2']) expect(b.unit(id).attrs.hp).toBe(baseline.unit(id).attrs.hp);

    for (const session of [b, baseline]) {
      round(session, { s: cmd('ward', ['s']) });
      session.unit('s').attrs.mp = 0;
      round(session, { s: cmd('wood') });
      session.unit('s').attrs.mp = 5000;
    }
    expect(preview(b, input, 'fire').reactionName).toBe('混沌');
    for (const session of [b, baseline]) round(session, { s: cmd('fire') });
    expect(b.unit('t2').attrs.hp).toBe(baseline.unit('t2').attrs.hp);
    expect(preview(b, input, 'earth').effects).toContain('天人已点亮 火，本次施放后为 2/5 行。');
    expect(preview(b, input, 'earth').reactionName).toBe('烬垒');
    expect(b.log().filter(e => e.type === 'mechanicTriggered' && e.name === '混沌')).toHaveLength(2);
  });

  it('追加截流走封印抵抗，抵抗仍耗冷却；第1回合触发后第4回合恢复', () => {
    const { input } = setup('luoshu', ['3.3', '4.3', '7.2']);
    input.statusDefs!.push({ id: 'resist', name: '抗封', kind: 'resist', sealHitTakenFactor: 0 });
    const b = createBattle(input);
    b.applyStatus('t', 'resist', 6);
    seal(b, 'earth');
    expect(preview(b, input, 'wood').effects).toContain('本次封印命中率 +10%。');
    round(b, { s: cmd('wood') });
    expect(st(b, 't', 'seal')).toBeUndefined();
    for (const id of ['t1', 't2']) expect(st(b, id, 'seal')).toBeDefined();
    expect(b.log()).toContainEqual(expect.objectContaining({ type: 'miss', kind: 'seal', targetId: 't' }));
    const resumed = restoreBattle(input, b.snapshot(), [...b.log()]);
    for (const session of [b, resumed]) {
      expect(preview(session, input, 'metal').effects).toContain('镇世双克冷却中，第 4 回合可再次触发。');
      round(session, { s: cmd('metal') });
      round(session, { s: cmd('fire') });
      round(session, { s: cmd('water') });
      expect(session.log().filter(e => e.type === 'mechanicTriggered').map(e => e.name))
        .toEqual(['裂土', '镇世·截流', '断枝', '熔锋', '蒸腾', '镇世·熔锋']);
    }
    expect(resumed.snapshot()).toEqual(b.snapshot());
  });
});

describe('天衍同类减益保留较强档位', () => {
  it('同类状态按经脉强度取值并与施放顺序无关', () => {
    for (const { status, skill, mark, node, attr, expected } of [
      {
        status: 'bind',
        skill: 'wood',
        mark: null,
        node: '1.2',
        attr: 'speed',
        expected: 75,
      },
      {
        status: 'foundation_break',
        skill: 'wood',
        mark: 'earth',
        node: '2.2',
        attr: 'magicDef',
        expected: 225,
      },
      {
        status: 'melt',
        skill: 'fire',
        mark: 'metal',
        node: '2.3',
        attr: 'magicAtk',
        expected: 800,
      },
    ] as const) {
      for (const weakFirst of [false, true]) {
        const { input } = setup('luoshu', [node], 1);
        const weak = setup('luoshu', [], 1).input.units[0];
        input.units[1] = {
          ...weak,
          id: 'a',
          attrs: { ...weak.attrs, speed: weakFirst ? 1200 : 300 },
        };
        const b = createBattle(input);
        if (mark) {
          seal(b, mark);
          b.applyStatus('a', T('mark.' + mark), 1);
        }
        round(b, { s: cmd(skill), a: cmd(skill) });
        expect(st(b, 't', status)?.sourceId).toBe('s');
        expect(effectiveAttrs(b.unit('t'))[attr]).toBe(expected);
      }
    }
  });
});

describe('天衍第二轮条件收益', () => {
  it('燎原按实际缺位增伤并限制余火人数', () => {
    for (const { wild, enemies } of [false, true].flatMap((wild) =>
      [1, 2, 3, 4, 5].map((enemies) => ({ wild, enemies })),
    )) {
      const nodes = wild ? ['4.1'] : [];
      const { b } = setup('hetu', nodes, enemies);
      seal(b, 'wood');
      round(b, { s: cmd('fire') });
      const bonus = wild
        ? [0.3, 0.3, 0.3, 0.15, 0][enemies - 1]
        : [0.15, 0.15, 0.15, 0, 0][enemies - 1];
      expect(damage(b)).toBe(Math.floor(1677 * (1.12 + bonus)));
      const plain = setup('hetu', nodes, enemies).b;
      seal(plain, 'fire');
      round(plain, { s: cmd('fire') });
      expect(damage(plain)).toBe(1677);

      const { b: ember } = setup('hetu', ['2.1', ...nodes], enemies);
      seal(ember, 'wood');
      round(ember, { s: cmd('fire') });
      const dotCount = wild ? [0, 1, 2, 3, 3] : [0, 1, 2, 2, 2];
      expect(
        ember.state.units.filter((u) => st(ember, u.id, 'ember')),
      ).toHaveLength(dotCount[enemies - 1]);
      expect(st(ember, 't', 'ember')).toBeUndefined();
      expect(
        ember
          .log()
          .filter(
            (e) =>
              e.type === 'damage' && e.sourceId === 's' && e.kind === 'spell',
          ),
      ).toHaveLength(enemies);
    }
  });
  it('最后一击结算胜负时仍会完成凝露恢复', () => {
    for (const rain of [false, true]) {
      const { b } = setup('hetu', rain ? ['2.3'] : [], 1);
      b.unit('a').attrs.hp = 1000;
      b.unit('t').attrs.hp = 1;
      seal(b, 'metal');
      round(b, { s: cmd('water') });
      expect(b.finished).toBe(true);
      expect(b.unit('a').attrs.hp).toBe(1624);
      expect(b.log().filter((e) => e.type === 'heal')).toHaveLength(1);
    }
  });
  it('润物档位排除气血不可恢复的伤员', () => {
    for (const reason of ['wound', 'reject'] as const) {
      const { input } = setup('hetu', ['2.3']);
      if (reason === 'reject') {
        input.skills!.push({
          id: 'fixture.reject',
          name: '拒疗',
          tags: ['passive'],
          targeting: { side: 'self' },
          effects: [],
          innate: { rejectHpRecovery: true },
        });
        input.units[0].passives!.push('fixture.reject');
      }
      const b = createBattle(input);
      b.unit('a').attrs.hp = 5000;
      b.unit('s').attrs.hp = reason === 'wound' ? 1000 : 1;
      if (reason === 'wound') b.unit('s').wound = 9000;
      seal(b, 'metal');
      round(b, { s: cmd('water') });
      expect(b.unit('a').attrs.hp).toBe(5624);
      expect(b.unit('s').attrs.hp).toBe(reason === 'wound' ? 1000 : 1);
    }
  });
  it('滋荣治疗档位在施加时固定', () => {
    for (const { single, first, second } of [
      { single: true, first: 1360, second: 1720 },
      { single: false, first: 1251, second: 1502 },
    ]) {
      const { b } = setup('hetu', ['2.3']);
      b.unit('a').attrs.hp = 1000;
      if (!single) b.unit('s').attrs.hp = 9900;
      seal(b, 'water');
      round(b, { s: cmd('wood') });
      expect(b.unit('a').attrs.hp).toBe(first);
      expect(st(b, 'a', single ? 'regrowth_single' : 'regrowth')).toBeDefined();
      if (single) b.unit('s').attrs.hp = 1000;
      else expect(b.unit('s').attrs.hp).toBe(10000);
      round(b);
      expect(b.unit('a').attrs.hp).toBe(second);
      if (single) expect(b.unit('s').attrs.hp).toBe(1000);
    }
  });
});
