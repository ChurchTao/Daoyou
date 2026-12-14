import { readMemory, storeMemory } from '@daoyou/combat-core/memory';
import { createHash } from 'node:crypto';
import { createBattle, restoreBattle } from '@daoyou/combat-core/session';
import {
  type Command,
  type CreateBattleInput,
  type SkillDef,
} from '@daoyou/combat-core/types';
import { barriersOf, effectiveAttrs, effectiveSpeed, isStanding, placeBarrierInstance, resourceOf, statusesOf } from '@daoyou/combat-core/units';
import { combatTerm } from '@daoyou/game-content/combat/terms';
import { withCombatV6SkillPreviews } from '../combat/skill-previews.js';
import { CHARACTER_MANUALS_V1 } from '@daoyou/game-content/manuals';
import { DAO_RAGE_RESOURCE_ID } from '@daoyou/game-domain/equipment';
import { TIANYAN_FACT, TIANYAN_SKILL_ID, tianyanMarkOf } from '@daoyou/game-content/sects/tianyan';
import { TIANYAN_V6_DEFINITION as definition } from '@daoyou/game-content/sects/tianyan';
import { COMBAT_V6_CHARACTER_BUILD_VERSIONS as versions } from '@daoyou/game-domain/combat';
import { describe, expect, it } from 'vitest';
import { daoyouRulesetV6 } from '../combat/daoyou/index.js';
import { combatV6Units } from '../combat/presentation.js';
import { replayRound, replaySeeker, startReplayTimeline } from '../combat/replay-timeline.js';
import { compileManualCombat } from '@daoyou/game-content/manuals/combat';
import { createEmptySectCombatProgressV6 } from './build-state.js';
import { compileSectDefinitionV6 } from './compiler.js';
const S = (id: string) => 'tianyan.skill.' + id;
const T = (id: string) => 'tianyan.status.' + id;
const deterministicRuleset = {
  ...daoyouRulesetV6,
  formulas: {
    ...daoyouRulesetV6.formulas,
    normalAttackHitChance: () => 1,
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
const fixtureSkills: SkillDef[] = [
  {
    id: 'test.spell', name: '测试神通', tags: ['spell'], formula: 'spell',
    targeting: { side: 'enemy', mode: 'explicit' }, effects: [{ type: 'strike', kind: 'spell', power: 1 }],
  },
  {
    id: 'test.art', name: '测试器诀', tags: ['art'],
    targeting: { side: 'self' }, effects: [],
  },
  {
    id: 'test.control_immune', name: '免疫控制', tags: ['passive'],
    targeting: { side: 'self' }, effects: [], innate: { immuneStatusCategories: ['control'] },
  },
  {
    id: 'test.dispel_regrowth', name: '移除滋荣', tags: ['support'],
    targeting: { side: 'self' }, effects: [{ type: 'changeStatuses',
      selection: { match: { statusIds: [T('regrowth')], dispellable: true }, order: 'category' },
      change: { operation: 'remove', matchReplacement: true }, guard: 'group', fallbackSelf: true }],
  },
  {
    id: 'test.new_barriers', name: '依次施盾', tags: ['support'],
    targeting: { side: 'self' }, effects: [2, 180, 200].map(power => ({
      type: 'applyBarrier', id: 'test.barrier.' + power, kind: 'test.barrier.' + power,
      name: '测试护盾', power, duration: 2,
    })),
  },
];
function setup(pathName = 'hetu', wanted: string[] = [], enemies = 5, elementalLevel = 120, canonLevel = elementalLevel) {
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
      m.id === 'tianyan.method.canon' ? canonLevel : elementalLevel,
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
    magicAtk: 500,
    magicDef: 400,
    physicalAtk: 1000,
    physicalDef: 300,
    speed: 1000,
    spellCritRate: 0,
    critRate: 0,
  };
  const input: CreateBattleInput = {
    seed: 12,
    versions,
    skills: [...p.skills, ...fixtureSkills],
    statusDefs: [
      ...p.statusDefs,
      { id: 'buff.a', name: '增益甲', kind: 'buff.a', category: 'buff' },
      { id: 'buff.b', name: '增益乙', kind: 'buff.b', category: 'buff', interceptHostileAction: true },
      { id: 'test.skill_seal', name: '技能封印', kind: 'test.skill_seal', category: 'control', isSeal: true, sealScope: 'skills' },
      { id: 'test.attack_seal', name: '封普攻', kind: 'test.attack_seal', category: 'control', isSeal: true, sealScope: 'attack' },
      { id: 'test.dot', name: '持续伤害', kind: 'test.dot', category: 'dot' },
      { id: 'test.art_defense', name: '护体器诀', kind: 'test.art_defense', category: 'buff', dispelClass: 'art', damageTakenSpell: 0.8 },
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
        resources: [{ id: DAO_RAGE_RESOURCE_ID, current: 150, max: 150 }],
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
type Battle = ReturnType<typeof setup>['b'];
function round(b: Battle, commands: Record<string, Command> = {}) {
  for (const unit of b.state.units)
    if (isStanding(unit)) b.submit(unit.id, commands[unit.id] ?? { type: 'defend' });
  b.drain();
  b.lockAndResolve();
  return b.drain();
}
const option = (b: Battle, id: string) => b.queryCommands('s').skills.find(entry => entry.skillId === S(id));
const damage = (events: ReturnType<typeof round>) => events.filter(event => event.type === 'damage' && event.sourceId === 's');
const use = (skillId: string, ...targets: string[]): Command => ({ type: 'skill', skillId, targets });

describe('天衍手游构筑', () => {
  it('战斗预览复用生克释义，并按已激活的止戈替换截流效果', () => {
    const preview = (nodes: string[], mark: string, skill: string) => {
      const { b, input } = setup('luoshu', nodes);
      b.applyStatus('s', T('mark.' + mark), 1);
      return withCombatV6SkillPreviews(b.snapshot(), input.skills!, input.statusDefs!,
        b.queryCommands('s')).skillPreviews?.[S(skill)];
    };
    expect(preview([], 'wood', 'fire')?.effects).toContain(combatTerm('燎原')!.description);
    expect(preview([], 'water', 'earth')?.effects[0]).toContain(combatTerm('截流')!.description);
    const node = definition.paths.flatMap(path => path.nodes).find(n => n.id.endsWith('.heavy_weaken'))!;
    expect(preview(['heavy_weaken'], 'water', 'earth')?.effects).toEqual([node.description]);
  });

  it('固定种子保留山河压伤在相生、相克与普通命中后的顺序', () => {
    const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
    const configurations = [
      { nodes: ['formation'], mark: 'earth', rates: [0.20] },
      { nodes: ['hold_defense'], mark: 'fire', rates: [0.22] },
      { nodes: ['guard'], mark: 'fire', rates: [0.12, 0.12] },
      { nodes: ['heavy_weaken'], mark: 'water', rates: [0.24] },
      { nodes: [], mark: 'water', rates: [0.12] },
    ];
    const summaries = configurations.map(({ nodes, mark, rates }) => {
      const { b, input } = setup(nodes.includes('guard') ? 'hetu' : 'luoshu', nodes, 3);
      if (mark === 'fire') {
        round(b);
        storeMemory(b.unit('s'), TIANYAN_FACT.Generate, 1, 1, 2);
        b.applyStatus('t', T('melt'), 2, 's');
      }
      b.applyStatus('s', T('mark.' + mark), 1);
      const timeline = startReplayTimeline(b.state, input.statusDefs, b.log().length - 1);
      for (const unit of b.state.units)
        b.submit(unit.id, unit.id === 's' ? cmd('earth') : { type: 'defend' });
      const trace = replayRound(timeline, b.state, input.statusDefs, b.log().length - 1);
      b.lockAndResolve(trace.capture);
      const snapshot = b.snapshot();
      trace.finish(snapshot, b.log().length - 1);
      expect(snapshot.units.flatMap(unit => statusesOf(unit).filter(status => status.id === T('weaken')).map(status => status.priority))).toEqual(rates);
      expect(replaySeeker(timeline)(timeline.frames.length).units).toEqual(combatV6Units(snapshot, input.statusDefs));
      return [hash(b.log()), hash(timeline), snapshot.rngState];
    });
    expect(summaries).toMatchInlineSnapshot(`
      [
        [
          "1989b3529e00cacbd273b150ae090760782923e2fed1fe36f11e1c61b3f262b5",
          "20e2ebf25044406b8261ce7d3c78981fd12d0dd08138f5339a21600ccf4589da",
          12,
        ],
        [
          "e6fa88117d901944f5ec1cc31a00b0117b231e19ceb478e2f66564b2208de389",
          "4ac2837cf535711ff3671342f7c4f6a6c3e0da97605c4b35928456fc5c1d8f6c",
          12,
        ],
        [
          "159056aec3ec7bf1599ec47e704dc1796824145918d1affe33bf8389a79192b1",
          "f6b0c22ccff99fa6ac0e4e03d18431d1e3f53455041af1de1d44e7031eb3f0ee",
          12,
        ],
        [
          "37adff319ee8abc659d2de5622219add7ba5876664786ba1323ce803efad72bd",
          "7de78fffe5d4841d74197c18ee83b0f3c84d133718abb625764763144348f534",
          12,
        ],
        [
          "2e70527fb04657fe60bb925b3300d5cbd3c00a7ec9b4e4f06f970d17ab5e31aa",
          "4d25c366c508350b6fd4cd41ce1d795f2b1f3614cdaf465fc7068cdbc361bd39",
          1831565825,
        ],
      ]
    `);
  });

  it('固定种子保留五行相克附效的全量战报与回放', () => {
    const { b, input } = setup('luoshu', ['refuse'], 5);
    b.applyStatus('s', T('mark.metal'), 1);
    const timeline = startReplayTimeline(b.state, input.statusDefs, b.log().length - 1);
    for (const element of ['fire', 'water', 'earth', 'wood', 'metal'] as const) {
      for (const unit of b.state.units) if (isStanding(unit)) {
        const command: Command = unit.id === 's' ? cmd(element) :
          unit.id === 't' && element === 'earth' ? { type: 'attack', target: 'a' } : { type: 'defend' };
        b.submit(unit.id, command);
      }
      const trace = replayRound(timeline, b.state, input.statusDefs, b.log().length - 1);
      b.lockAndResolve(trace.capture);
      trace.finish(b.snapshot(), b.log().length - 1);
    }
    const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
    expect(b.log().flatMap(event => event.type === 'mechanicTriggered' && event.mechanicId === 'tianyan.reaction.overcome' ? [event.name] : []))
      .toMatchInlineSnapshot(`
        [
          "熔锋",
          "蒸腾",
          "截流",
          "裂土",
          "断枝",
        ]
      `);
    expect([hash(b.log()), hash(timeline), b.snapshot().rngState]).toMatchInlineSnapshot(`
      [
        "5f16226dfa30d1aa1d7474d20e64ba05664f080486c003a7aded24c620b9ca79",
        "4ebc59fcfca0c92ee3232338accf1618c81df308075a8f3d00067abde792dcc6",
        12,
      ]
    `);
    expect(b.log().filter(event => event.type === 'statusRemoved' && event.statusId === T('weaken')))
      .toContainEqual(expect.objectContaining({ unitId: 't', reason: 'consumed' }));
    expect(replaySeeker(timeline)(timeline.frames.length).units).toEqual(combatV6Units(b.snapshot(), input.statusDefs));
  });

  it.each([[20, 2, 1], [60, 3, 1], [120, 3, 2], [180, 3, 2]])(
    '按心法等级 %i 解锁普通席位和绝技', (level, group, wood) => {
      const { b, p } = setup('hetu', [], 5, level);
      expect(option(b, 'fire')?.targetCount).toBe(group);
      expect(option(b, 'water')?.targetCount).toBe(group);
      expect(option(b, 'wood')?.targetCount).toBe(wood);
      expect(p.activeSkillIds.includes(TIANYAN_SKILL_ID.Ultimate)).toBe(level >= 60);
      expect(p.activeSkillIds).toHaveLength(level >= 60 ? 7 : 5);
    },
  );

  it('两个中央终点接通任一第六层，各自动面板成长一次', () => {
    for (const path of definition.paths) {
      for (const slot of [1, 2, 3]) {
        const branch = [...path.nodes.filter(node => node.slot === slot && node.layer < 7),
          path.nodes.find(node => node.layer === 7 && node.slot === 2)!];
        const progress = createEmptySectCombatProgressV6(definition.id, path.id,
          Object.fromEntries(definition.methods.map(method => [method.id, 180])));
        progress.meridianDepth = 7;
        progress.meridianLoadouts.find(loadout => loadout.pathId === path.id)!.nodeIds = branch.map(node => node.id);
        const result = compileSectDefinitionV6({ definition, progress, characterLevel: 180 });
        expect(result.ok).toBe(true);
        if (!result.ok) continue;
        const projected = result.projection;
        expect(projected.passiveSkillIds).toContain(branch.at(-1)!.passives![0].definition.id);
        const mods = path.nodes.filter(node => node.automatic && node.layer === 7).flatMap(node => node.panel ?? []);
        expect(mods.map(mod => mod.value)).toEqual(path.id.endsWith('hetu') ? [240, 25] : [20, 15]);
      }
    }
  });

  it('无印首招享折扣，木印开场和燎原按实际冻结席位收费', () => {
    const { b } = setup('hetu', [], 3);
    expect(tianyanMarkOf(b.unit('s'))).toBeUndefined();
    round(b, { s: cmd('fire') });
    expect(b.unit('s').attrs.mp).toBe(9903);
    expect(tianyanMarkOf(b.unit('s'))).toBe('fire');
    expect(option(b, 'five_qi')?.canExecuteNow).toBe(false);

    const { b: wildfire } = setup('hetu', ['wood_open', 'flare'], 5);
    expect(tianyanMarkOf(wildfire.unit('s'))).toBe('wood');
    expect(option(wildfire, 'fire')?.targetCount).toBe(5);
    const fire = round(wildfire, { s: cmd('fire') });
    expect(wildfire.unit('s').attrs.mp).toBe(9834);
    expect(damage(fire)).toHaveLength(5);
  });

  it('归元生式一次扣费、五席，治疗在下一个单位之前完成，休息一回合', () => {
    const { b } = setup('hetu', ['wood_open']);
    round(b, { s: cmd('fire') });
    b.unit('s').attrs.hp = 3000;
    b.unit('a').attrs.hp = 1000;
    expect(option(b, 'five_qi')).toMatchObject({ canExecuteNow: true, targetCount: 5 });
    const events = round(b, { s: cmd('five_qi'), a: { type: 'attack', target: 't' } });
    expect(resourceOf(b.unit('s'), DAO_RAGE_RESOURCE_ID)?.current).toBe(20);
    expect(damage(events).map(hit => hit.amount)).toEqual([873, 558, 558, 558, 558]);
    expect(b.unit('s').attrs.hp).toBe(3312);
    expect(b.unit('a').attrs.hp).toBe(1312);
    const lastDamage = events.findLastIndex(event => event.type === 'damage' && event.sourceId === 's');
    const firstHeal = events.findIndex(event => event.type === 'heal' && event.sourceId === 's');
    const allyAttack = events.findLastIndex(event => event.type === 'damage' && event.sourceId === 'a');
    expect(firstHeal).toBeGreaterThan(lastDamage);
    expect(allyAttack).toBeGreaterThan(firstHeal);
    expect(option(b, 'fire')?.canExecuteNow).toBe(false);
    const rest = round(b, { s: cmd('fire') });
    expect(damage(rest)).toHaveLength(0);
    expect(option(b, 'fire')?.canExecuteNow).toBe(true);
    expect(option(b, 'five_qi')?.canExecuteNow).toBe(false);
    expect(tianyanMarkOf(b.unit('s'))).toBe('fire');
  });

  it('全拦截不回血但仍调息，最后一击结束战斗仍结清回血', () => {
    const { b: guarded } = setup('hetu', ['wood_open'], 1);
    round(guarded, { s: cmd('fire') });
    guarded.applyStatus('t', 'buff.b', 3);
    guarded.unit('a').attrs.hp = 1000;
    const blocked = round(guarded, { s: cmd('five_qi') });
    expect(blocked.some(event => event.type === 'heal' && event.sourceId === 's')).toBe(false);
    expect(guarded.unit('a').attrs.hp).toBe(1000);
    expect(option(guarded, 'fire')?.canExecuteNow).toBe(false);

    const { b } = setup('hetu', ['wood_open'], 1);
    round(b, { s: cmd('fire') });
    b.unit('t').attrs.hp = 1;
    b.unit('a').attrs.hp = 1000;
    const victory = round(b, { s: cmd('five_qi') });
    expect(victory.filter(event => event.type === 'heal' && event.sourceId === 's')).toHaveLength(1);
    expect(b.unit('a').attrs.hp).toBe(1312);
    expect(b.state.result?.winner).toBe(0);
  });

  it('镇心只允许一次可驱散技能封印中的自净，按原费用和冷却结算', () => {
    const { b } = setup('hetu', ['self_cleanse']);
    b.applyStatus('s', 'test.skill_seal', 4, 't');
    expect(option(b, 'clarity')).toMatchObject({ canExecuteNow: true, selectableTargetIds: ['s'] });
    round(b, { s: cmd('clarity', ['s']) });
    expect(statusesOf(b.unit('s')).find(status => status.id === 'test.skill_seal')).toBeUndefined();
    expect(b.unit('s').attrs.mp).toBe(9924);
    round(b);
    b.applyStatus('s', 'test.skill_seal', 4, 't');
    expect(option(b, 'clarity')?.canExecuteNow).toBe(false);
  });

  it('归元克式走单点击、40% 法防穿透，超厚盾额外消耗只扣盾', () => {
    const { b } = setup('luoshu');
    b.applyStatus('s', T('mark.wood'), 1);
    round(b, { s: cmd('metal') });
    expect(option(b, 'five_qi')).toMatchObject({ canExecuteNow: true, targetCount: 1 });
    const target = b.unit('t');
    target.attrs.magicDef = 750;
    const hp = target.attrs.hp;
    const events = round(b, { s: cmd('five_qi') });
    expect(target.attrs.hp).toBe(hp - 877);
    expect(damage(events)).toHaveLength(1);

    const { b: shielded } = setup('luoshu');
    shielded.applyStatus('s', T('mark.wood'), 1);
    round(shielded, { s: cmd('metal') });
    const guarded = shielded.unit('t');
    placeBarrierInstance(guarded, { id: 'test.barrier', kind: 'test.barrier', name: '测试盾', current: 2000,
      remainingRounds: 3, appliedRound: 1, sourceId: 't' });
    const full = guarded.attrs.hp;
    round(shielded, { s: cmd('five_qi') });
    expect(barriersOf(guarded)).toHaveLength(0);
    expect(guarded.attrs.hp).toBe(full);
  });

  it('固定种子保留归元两式、法连限制和调息的整场战报及回放', () => {
    const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
    const cases = [
      { form: 'generate', enemies: 5 },
      { form: 'overcome', enemies: 5 },
      { form: 'both', enemies: 5 },
      { form: 'blocked', enemies: 1 },
      { form: 'victory', enemies: 1 },
      { form: 'reflected', enemies: 5 },
    ];
    const traces = cases.map(({ form, enemies }, index) => {
      const { input } = setup('hetu', [], enemies);
      input.seed = 3179 + index;
      input.ruleset = daoyouRulesetV6;
      const repeat = 'test.guaranteed_spell_repeat';
      input.skills!.push({ id: repeat, name: '法术连击', tags: ['passive'], targeting: { side: 'self' },
        effects: [], innate: { spellRepeat: { chance: 1, factor: 1 } } });
      const source = input.units.find(unit => unit.id === 's')!;
      source.passives = [...source.passives ?? [], repeat];
      if (form === 'reflected') {
        const reflect = 'test.spell_reflection';
        input.skills!.push({ id: reflect, name: '灵法反震', tags: ['passive'], targeting: { side: 'self' }, effects: [], hooks: [{
          on: 'onBeHit', retaliation: true, targetIsSelf: true, requireKind: 'spell',
          aim: 'hookSource', effects: [{ type: 'strike', kind: 'fixed', power: 100 }],
        }] });
        input.units.find(unit => unit.id === 't')!.passives = [reflect];
      }
      const b = createBattle(input);
      round(b);
      const actor = b.unit('s');
      if (form !== 'overcome') storeMemory(actor, TIANYAN_FACT.Generate, 1, 1, 2);
      if (form === 'both' || form === 'overcome') storeMemory(actor, TIANYAN_FACT.Overcome, 1, 1, 2);
      actor.attrs.hp = form === 'reflected' ? 10 : 3000;
      actor.actionHistory = { lastAttackKind: 'spell', lastAttackTargetId: 't' };
      b.unit('a').attrs.hp = 1000;
      if (form === 'victory') b.unit('t').attrs.hp = 1;
      if (form === 'blocked') b.applyStatus('t', 'buff.b', 3);
      if (form === 'overcome') placeBarrierInstance(b.unit('t'), {
        id: 'test.five_qi_barrier', kind: 'test.five_qi_barrier', name: '测试持久盾', current: 2000,
        remainingRounds: 4, sourceId: 't', appliedRound: 0,
      });
      const start = b.log().length;
      const timeline = startReplayTimeline(b.state, input.statusDefs, start - 1);
      for (const cast of [true, false]) {
        if (b.finished) break;
        for (const unit of b.state.units) if (isStanding(unit))
          b.submit(unit.id, unit.id === 's' ? cmd(cast ? 'five_qi' : 'fire') : { type: 'defend' });
        const trace = replayRound(timeline, b.state, input.statusDefs, b.log().length - 1);
        b.lockAndResolve(trace.capture);
        trace.finish(b.snapshot(), b.log().length - 1);
      }
      const snapshot = b.snapshot();
      if (form === 'reflected') {
        expect(actor.flags.downed).toBe(true);
        const hits = b.log().slice(start).filter(event => event.type === 'damage' && event.sourceId === 's');
        expect(hits).toHaveLength(5);
      }
      expect(actor.actionHistory?.lastAttackKind).toBeUndefined();
      expect(b.log().slice(start).some(event => event.type === 'mechanicTriggered' && event.mechanicId === repeat)).toBe(false);
      expect(replaySeeker(timeline)(timeline.frames.length).units).toEqual(combatV6Units(snapshot, input.statusDefs));
      return [form, snapshot.result?.winner ?? null, hash(b.log()), hash(timeline), snapshot.rngState];
    });
    expect(traces).toMatchInlineSnapshot(`
      [
        [
          "generate",
          null,
          "8905cfac02c4c0eefaf61b6c9e691e8e11f1eb5c0f646d4a449afa4330a6cb6b",
          "c6c460231c8a2aaebd65f912fef2d8260180c17a2cdfd1432464ccb4e4ff9cf0",
          567897652,
        ],
        [
          "overcome",
          null,
          "89b092b0969d0150af53ffca985d6ccd4290550959186e74d6177fdba273bf64",
          "6c1449b4820624ef941b9d68a131aa420a4726d255ef921fdf62b5cd1b44c876",
          1831568993,
        ],
        [
          "both",
          null,
          "460a8ec3b6147e9d0c6cc41a08061af597952402ba71194f753c031341f993ad",
          "9b9e9b2a0d7ee3ff91032665fee31ecef4e3e0e61237def5529139650038ee50",
          567897654,
        ],
        [
          "blocked",
          null,
          "34e17deab9805a0dfb8f3b4649c164368883ff113aeb727393f11fa32e7325fe",
          "73b14caee9a8aae19757859ee1017d6dfe993d702108ffcc7ca7e8f93f2062f1",
          3182,
        ],
        [
          "victory",
          0,
          "569ff8c9ad4a76dc54c46fd31fa9e5d5a32d310bdabe8f1310a87500f533fd19",
          "cd44f4773ecaf797e505ca12df2ff5b6eaced4f54f8f4582d97e97073a6db5ac",
          1831568996,
        ],
        [
          "reflected",
          null,
          "402f28cb317896bd1f783b12b132b470377a3851acc46006998103d71e02643b",
          "2840e0c894967010238e33cc3fd63434848e60a0e94f4ff8df1dca47cb717868",
          567897657,
        ],
      ]
    `);
  });

  it('天人只在相邻回合相生、首目标存活时为首目标追加一次', () => {
    const { b } = setup('hetu', ['wood_open', 'heaven'], 3);
    expect(damage(round(b, { s: cmd('fire') }))).toHaveLength(3);
    const earth = round(b, { s: cmd('earth') });
    expect(damage(earth)).toHaveLength(3);
    expect(earth.filter(event => event.type === 'mechanicTriggered' && event.mechanicId === 'tianyan.heaven')).toHaveLength(1);
    round(b);
    expect(damage(round(b, { s: cmd('metal') }))).toHaveLength(1);
  });

  it('固定种子保留普通五行、追加席、余烬、定波和淬华的伤害及回放', () => {
    const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
    const cases = [
      { path: 'hetu', skill: 'fire', nodes: [], mark: 'fire', enemies: 5 },
      { path: 'hetu', skill: 'fire', nodes: [], mark: 'wood', enemies: 1 },
      { path: 'hetu', skill: 'fire', nodes: ['flare'], mark: 'wood', enemies: 5 },
      { path: 'hetu', skill: 'fire', nodes: ['field'], mark: 'wood', enemies: 2 },
      { path: 'luoshu', skill: 'water', nodes: [], mark: 'fire', enemies: 3 },
      { path: 'luoshu', skill: 'water', nodes: ['focus'], mark: 'fire', enemies: 3 },
      { path: 'hetu', skill: 'metal', nodes: ['split'], mark: 'earth', enemies: 3 },
    ];
    const summaries = cases.map(({ path, skill, nodes, mark, enemies }, index) => {
      const { input } = setup(path, nodes, enemies);
      input.seed = 892 + index;
      input.ruleset = daoyouRulesetV6;
      const b = createBattle(input);
      b.applyStatus('s', T('mark.' + mark), 1);
      const start = b.log().length;
      const timeline = startReplayTimeline(b.state, input.statusDefs, start - 1);
      for (const unit of b.state.units) b.submit(unit.id, unit.id === 's' ? cmd(skill) : { type: 'defend' });
      const trace = replayRound(timeline, b.state, input.statusDefs, b.log().length - 1);
      b.lockAndResolve(trace.capture);
      const snapshot = b.snapshot();
      trace.finish(snapshot, b.log().length - 1);
      expect(replaySeeker(timeline)(timeline.frames.length).units).toEqual(combatV6Units(snapshot, input.statusDefs));
      return [skill, ...nodes, b.log().slice(start).filter(event => event.type === 'damage').map(event => event.amount),
        hash(b.log()), hash(timeline), snapshot.rngState];
    });
    expect(summaries).toMatchInlineSnapshot(`
      [
        [
          "fire",
          [
            485,
            401,
            400,
          ],
          "53671cb702fd410329019a222d3fec3f328be78d3527f4f60b2ffdfaff4b1a30",
          "6aaa9b93c28c6c50b0fe4b4ef861b301187772154470cf23f7cb3f71950bf22f",
          1199731035,
        ],
        [
          "fire",
          [
            585,
          ],
          "1242057a8df291a96b9f0401da37abc0358a6347aa9f974eaa4081826227679d",
          "3c28f9661ca6ce4c920853003f2bfb27e332ee06ab586e26c73f5b8424e6403b",
          1831566706,
        ],
        [
          "fire",
          "flare",
          [
            512,
            396,
            407,
            384,
            263,
          ],
          "708f72071be805d82390b8110480275a5080cb4812b1f866eaa1af94812d4915",
          "c4812b4009c937cc590d86036f12e0df4f9a8803c5f1fb26a6944c0b293acea9",
          567895367,
        ],
        [
          "fire",
          "field",
          [
            540,
            425,
          ],
          "824eeecab1c134c7ef3eb6c228e1a90c1f312fcfe78016ca2694127e7933e40a",
          "e3a462fb9e98577ff620c717bbd262c6ec736da76342879fe00c86d2a60cbdf2",
          3663132521,
        ],
        [
          "water",
          [
            532,
            441,
            420,
          ],
          "03285ec28ca67fb58f47d8fdd2a880881b556fc466cd8dd4a0401315940da157",
          "9028ae78acfb0e19b7f27c5c0fc71f557138bc43062dc8aeb96f115250005c13",
          1199731039,
        ],
        [
          "water",
          "focus",
          [
            733,
          ],
          "9c3e4e3ad031c637025a8d64c7b233b6e2d3a1bcb8be054d6e2d80dd4dd5e6d7",
          "6d32e78135706d00602f86237eb42bf778a9c5e28ee86e28d8551b5d7bbc8670",
          1831566710,
        ],
        [
          "metal",
          "split",
          [
            683,
            360,
          ],
          "d2ffc6539ac70529468fc4bae365445afec70bbfc1d7359d7b333fe76c7d9de4",
          "8a3b2af25fea49fad83e86633d5efd19e9cdfa2a683ff97eb8e68ae0aa6b11bb",
          3663132524,
        ],
      ]
    `);
  });

  it('镇世只在首目标存活时保印，回印单独处理击倒，镇世至 R+3 可再次触发', () => {
    const { b } = setup('luoshu', ['retain', 'control'], 3);
    b.applyStatus('s', T('mark.fire'), 1);
    round(b, { s: cmd('water') });
    expect(tianyanMarkOf(b.unit('s'))).toBe('fire');
    expect(readMemory(b.unit('s'), TIANYAN_FACT.ControlReady)).toBe(4);
    b.unit('t').attrs.hp = 1;
    round(b, { s: cmd('water') });
    expect(tianyanMarkOf(b.unit('s'))).toBe('fire');
    expect(readMemory(b.unit('s'), TIANYAN_FACT.ControlReady)).toBe(4);
    expect(readMemory(b.unit('s'), 'tianyan_retain')).toBe(1);
    round(b);
    round(b, { s: cmd('water', ['t1']) });
    expect(tianyanMarkOf(b.unit('s'))).toBe('fire');
    expect(readMemory(b.unit('s'), TIANYAN_FACT.ControlReady)).toBe(7);
  });

  it('固定种子保留五行余下结算的战报、回放和施法结果', () => {
    const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
    const cases = [
      { path: 'hetu', nodes: ['kill_mana'], skill: 'fire', mark: 'wood', mode: 'refund' },
      { path: 'hetu', nodes: ['extend_shield', 'heaven'], skill: 'metal', mark: 'earth', mode: 'extend' },
      { path: 'luoshu', nodes: ['strip_hard', 'exposed'], skill: 'metal', mark: 'wood', mode: 'dispel' },
      { path: 'luoshu', nodes: ['strip_shield'], skill: 'metal', mark: 'wood', mode: 'barrier' },
      { path: 'luoshu', nodes: ['take_rage'], skill: 'water', mark: 'fire', mode: 'rage' },
      { path: 'luoshu', nodes: ['late_speed'], skill: 'water', mark: 'fire', mode: 'late' },
      { path: 'luoshu', nodes: ['retain'], skill: 'water', mark: 'fire', mode: 'retain' },
      { path: 'luoshu', nodes: ['control'], skill: 'water', mark: 'fire', mode: 'control' },
      { path: 'hetu', nodes: [], skill: 'fire', mark: 'wood', mode: 'invoked' },
      { path: 'hetu', nodes: [], skill: 'metal', mark: 'earth', mode: 'intercepted' },
    ];
    const summaries = cases.map(({ path, nodes, skill, mark, mode }, index) => {
      const { input } = setup(path, nodes, mode === 'intercepted' ? 1 : 3);
      input.seed = 6101 + index;
      input.ruleset = daoyouRulesetV6;
      input.statusDefs!.push({ id: 'test.defensive_buff', kind: 'test.defensive_buff', name: '护法', category: 'buff', attrMods: { magicDef: 100 } });
      if (mode === 'invoked') {
        input.skills!.push({ id: 'test.invoke_element', name: '派生法术', tags: ['art'], targeting: { side: 'enemy' }, effects: [{ type: 'invokeSkill', skillId: S(skill) }] });
        input.units[0].skills!.push('test.invoke_element');
      }
      const b = createBattle(input);
      const actor = b.unit('s');
      const target = b.unit('t');
      if (mode === 'extend') {
        round(b);
        storeMemory(actor, TIANYAN_FACT.Generate, 1, 1, 2);
        placeBarrierInstance(b.unit('a'), { id: 'tianyan.barrier.rampart', kind: 'tianyan.barrier.rampart', name: '烬垒', current: 200,
          remainingRounds: 1, sourceId: 's', appliedRound: 1 });
      }
      if (mode === 'refund' || mode === 'retain') target.attrs.hp = 1;
      if (mode === 'late') target.attrs.speed = actor.attrs.speed + 100;
      if (mode === 'rage') target.resources.push({ id: DAO_RAGE_RESOURCE_ID, current: 135, max: 150 });
      if (mode === 'dispel') {
        b.applyStatus('t', 'buff.a', 4);
        b.applyStatus('t', 'test.defensive_buff', 4);
      }
      if (mode === 'barrier') placeBarrierInstance(target, { id: 'test.barrier', kind: 'test.barrier', name: '护盾', current: 2300,
        remainingRounds: 3, sourceId: 't', appliedRound: 0 });
      if (mode === 'intercepted') b.applyStatus('t', 'buff.b', 3);
      b.applyStatus('s', T('mark.' + mark), 1);
      const timeline = startReplayTimeline(b.state, input.statusDefs, b.log().length - 1);
      for (const unit of b.state.units) b.submit(unit.id, unit.id === 's'
        ? mode === 'invoked' ? use('test.invoke_element', 't') : cmd(skill) : { type: 'defend' });
      const trace = replayRound(timeline, b.state, input.statusDefs, b.log().length - 1);
      b.lockAndResolve(trace.capture);
      const snapshot = b.snapshot();
      trace.finish(snapshot, b.log().length - 1);
      expect(replaySeeker(timeline)(timeline.frames.length).units).toEqual(combatV6Units(snapshot, input.statusDefs));
      return [mode, tianyanMarkOf(actor), actor.attrs.mp, resourceOf(target, DAO_RAGE_RESOURCE_ID)?.current ?? null,
        readMemory(actor, 'tianyan_extra_strip') ?? 0, hash(b.log()), hash(timeline), snapshot.rngState];
    });
    expect(summaries).toMatchInlineSnapshot(`
      [
        [
          "refund",
          "fire",
          9908,
          null,
          0,
          "bd3bcdac4d6f368966928bc18bec1d9063ece27d2aba8d384d320a0ef2ab3f43",
          "c97efc59bfad45abec690beedae4b5a73356c3daa54c9242574a4137bf918c07",
          1199736244,
        ],
        [
          "extend",
          "metal",
          9910,
          null,
          0,
          "babcd7e25d7df830a512491abbbe28d44b395305154ba3ba5a6d1938b309d001",
          "71280ac9df5ae2a28ee4e704c5a5c17778e6b27751ddea5c9c31b4781b66ee6c",
          3663137728,
        ],
        [
          "dispel",
          "metal",
          9910,
          null,
          1,
          "1ad4bcebeabc761caf7746632d8c2977490bf7e04795e9a84dd0dc30fb82c156",
          "d16bcdc0925f695da5d600ef9d02571e83eaebd0ede512f9074e018cee7aa06d",
          1831571916,
        ],
        [
          "barrier",
          "metal",
          9910,
          null,
          0,
          "1fde7d7cf97fb244962ae07d9ff183cf08146d6a7d2e7c6efd4e2f55faddb418",
          "7d6f61cfb79319f25b8f6191ced0a84c814d66542111814e338f5eaef0f66b56",
          1831571917,
        ],
        [
          "rage",
          "water",
          9898,
          135,
          0,
          "61e1e5ac761db8db7709a528646d3c79110cbb795bdd6829c5caaf0578069520",
          "ec0d1a05aeec02097af5379cbaa90e11325ee60025c46a27acbdbce8776eaf15",
          1199736248,
        ],
        [
          "late",
          "water",
          9898,
          null,
          0,
          "13bf846ce252759a9f6519a12d1ffb9050822e14a7aa36a7ec02cb93f1111a2b",
          "b008e493b858a2320925ce7c60e031b2d8d8dca8b7d52d0a12c1bfe06f30afdc",
          1199736249,
        ],
        [
          "retain",
          "fire",
          9898,
          null,
          0,
          "412af1ae55af167a6140ef41687980dbb45088a4a486e70525e527aa43fb45f4",
          "520700770b4cb19f66b738f34ba1b83f47344fa5f181df146ae407f14b18365a",
          1199736250,
        ],
        [
          "control",
          "fire",
          9900,
          null,
          0,
          "f3563eafb6f34b5eb4e9e3e2d33e65a0264255301f3ef3cdc189bd7164b755d0",
          "c1a8ccfb38351cae129184f49556856f1f2a0e7c3df769fa2ddeec7354bc7cd6",
          1831571921,
        ],
        [
          "invoked",
          "wood",
          9886,
          null,
          0,
          "4d7c767f07bdbeb799880a5ac881eed56b11cd45d61d320625cb84d6d18f7b2e",
          "1c99e494c19bd6689802fd5b2b3f0e297b3da2a9e15634410355ba6858ebdd8f",
          1199736252,
        ],
        [
          "intercepted",
          "metal",
          9910,
          null,
          0,
          "5ee9186ba5d124b1a97786a9890d845fc78fe0eec6bf5879a611147a68de96d9",
          "02fc5cae5cfb00f7b976bc5b01493a32893ea6071020b6f9b8415d2e472840db",
          6110,
        ],
      ]
    `);
  });

  it('定波只改变蒸腾的实际伤害、单席与定价', () => {
    const { b } = setup('luoshu', ['focus'], 3);
    expect(option(b, 'water')?.targetCount).toBe(3);
    b.applyStatus('s', T('mark.fire'), 1);
    expect(option(b, 'water')).toMatchObject({ targetCount: 1, costs: { mp: 100 } });
    const events = round(b, { s: cmd('water') });
    expect(b.unit('s').attrs.mp).toBe(9900);
    expect(damage(events)).toHaveLength(1);
    expect(b.unit('t').attrs.hp).toBe(10000 - 716);
  });

  it('抢势在首目标出手前结清，失去的战意在回放里同步', () => {
    const { input } = setup('luoshu', ['take_rage'], 1);
    input.seed = 4321;
    input.ruleset = daoyouRulesetV6;
    const b = createBattle(input);
    b.unit('t').resources.push({ id: DAO_RAGE_RESOURCE_ID, current: 135, max: 150 });
    b.applyStatus('s', T('mark.fire'), 1);
    const start = b.log().length;
    const timeline = startReplayTimeline(b.state, input.statusDefs, start - 1);
    b.submit('s', cmd('water'));
    b.submit('t', { type: 'attack', target: 'a' });
    b.submit('a', { type: 'defend' });
    const trace = replayRound(timeline, b.state, input.statusDefs, b.log().length - 1);
    b.lockAndResolve(trace.capture);
    const snapshot = b.snapshot();
    trace.finish(snapshot, b.log().length - 1);

    const events = b.log().slice(start);
    const damageIndex = events.findIndex(event => event.type === 'damage' && event.sourceId === 's' && event.targetId === 't');
    const rageIndex = events.findIndex(event => event.type === 'resourceChanged' && event.sourceId === 's' && event.unitId === 't');
    const targetAction = events.findIndex(event => event.type === 'actionStart' && event.unitId === 't');
    expect(rageIndex).toBeGreaterThan(damageIndex);
    expect(targetAction).toBeGreaterThan(rageIndex);
    expect(events[rageIndex]).toMatchObject({ before: 135, after: 115, resourceId: DAO_RAGE_RESOURCE_ID });
    expect(readMemory(b.unit('s'), 'tianyan_take_rage')).toBe(1);
    expect(readMemory(b.unit('t'), 'tianyan_take_rage_round')).toBeUndefined();
    expect(replaySeeker(timeline)(timeline.frames.length).units).toEqual(combatV6Units(snapshot, input.statusDefs));
  });

  it.each([{ nodes: ['exposed'], remaining: 286 }, { nodes: ['break_wall', 'strip_shield'], remaining: 0 }])(
    '断枝保留关联状态直到实际破盾，经脉破盾不透支气血', ({ nodes, remaining }) => {
      const { input } = setup('luoshu', nodes, 1);
      const wardId = 'test.status.spell_ward';
      const skill: SkillDef = { id: 'test.skill.spell_ward', name: '法术护盾', targeting: { side: 'self' }, tags: ['support'],
        effects: [{ type: 'applyStatus', statusId: wardId, duration: 3, self: true,
          afterApplied: [{ type: 'applyBarrier', id: wardId, kind: wardId, name: '法术护盾',
            power: 1080, fixedBase: true, duration: 3, linkToAppliedStatus: true, damageKinds: ['spell'] }] }] };
      input.skills!.push(skill);
      input.statusDefs!.push({ id: wardId, kind: wardId, category: 'buff', name: '法术护盾' });
      const target = input.units.find(unit => unit.id === 't')!;
      target.skills = [skill.id];
      target.skillLevels = { [skill.id]: 120 };
      target.attrs.speed = 1500;
      const b = createBattle(input);
      b.applyStatus('s', T('mark.wood'), 1);
      const events = round(b, { s: cmd('metal'), t: use(skill.id, 't') });
      expect(events).not.toContainEqual(expect.objectContaining({ type: 'statusRemoved', reason: 'dispel', unitId: 't' }));
      expect(b.unit('t').attrs.hp).toBe(10000);
      expect(barriersOf(b.unit('t')).reduce((total, barrier) => total + barrier.current, 0)).toBe(remaining);
      expect(statusesOf(b.unit('t')).some(status => status.id === wardId)).toBe(remaining > 0);
    },
  );

  it('断枝和解甲跳过器诀增益，破隙仅在拆掉普通防御增益时增伤', () => {
    for (const ordinaryDefense of [false, true]) {
      const { b } = setup('luoshu', ['strip_hard', 'exposed'], 1);
      b.applyStatus('s', T('mark.wood'), 1);
      b.applyStatus('t', 'test.art_defense', 4);
      if (ordinaryDefense) {
        b.applyStatus('t', 'buff.a', 2);
        // An ordinary defence buff uses the live status snapshot.
        statusesOf(b.unit('t')).find(status => status.id === 'buff.a')!.attrMods.magicDef = 40;
      }
      const events = round(b, { s: cmd('metal') });
      expect(statusesOf(b.unit('t')).some(status => status.id === 'test.art_defense')).toBe(true);
      expect(statusesOf(b.unit('t')).some(status => status.id === 'buff.a')).toBe(false);
      expect(damage(events).map(hit => hit.amount)).toEqual([ordinaryDefense ? 536 : 488]);
      expect(readMemory(b.unit('s'), 'tianyan_extra_strip')).toBe(ordinaryDefense ? 1 : undefined);
    }
  });

  it.each([
    { skill: 'wood', mark: 'wood', node: 'bind', expected: 92, stat: 'speed', duration: 1 },
    { skill: 'wood', mark: 'earth', node: 'foundation_break', expected: 360, stat: 'magicDef', duration: 2 },
    { skill: 'fire', mark: 'metal', node: 'melt', expected: 920, stat: 'physicalAtk', duration: 1 },
  ] as const)('$node 等强重施会刷新到新施加期限', ({ skill, mark, node, expected, stat, duration }) => {
    const { b } = setup('luoshu', duration === 2 ? ['extend_crack'] : [], 1);
    for (let i = 0; i < 2; i++) {
      b.applyStatus('s', T('mark.' + mark), 1);
      round(b, { s: cmd(skill) });
    }
    const target = b.unit('t');
    expect(effectiveAttrs(target)[stat]).toBe(expected);
    expect(statusesOf(target).find(status => status.id === T(node))).toMatchObject({ appliedRound: 2, remainingRounds: duration });
    for (let i = 0; i < duration; i++) round(b);
    expect(statusesOf(target).some(status => status.id === T(node))).toBe(false);
  });

  it('较弱减速保留原快照和时长', () => {
    const { b } = setup('luoshu', ['slow'], 1);
    round(b, { s: cmd('wood') });
    const enemy = b.unit('t');
    expect(effectiveSpeed(enemy)).toBe(84);
    enemy.attrs.speed = 50;
    const events = round(b, { s: cmd('wood') });
    expect(events).not.toContainEqual(expect.objectContaining({ type: 'statusApplied', statusId: T('bind') }));
    expect(effectiveSpeed(enemy)).toBe(50);
  });

  it.each([true, false])('截流在施加回合末结束，天衍先行动为 %s', casterFirst => {
    const { b } = setup('hetu', ['water_open'], 1);
    b.unit('t').skills = ['test.spell', 'test.art'];
    if (!casterFirst) b.unit('t').attrs.speed = 1500;
    let afterSeal: ReturnType<typeof b.queryCommands> | undefined;
    b.submit('s', cmd('earth'));
    b.submit('t', use('test.spell', 's'));
    b.drain();
    b.lockAndResolve(() => {
      if (statusesOf(b.unit('t')).some(status => status.id === T('seal'))) afterSeal = b.queryCommands('t');
    });
    const result = b.drain();
    expect(afterSeal?.skills.find(skill => skill.skillId === 'test.spell')?.executionReasons).toContain('seal-skills');
    expect(afterSeal?.skills.find(skill => skill.skillId === 'test.art')?.executionReasons).not.toContain('seal-skills');
    expect(result.some(event => event.type === 'actionFailed' && event.unitId === 't' && event.reason === 'seal-skills')).toBe(casterFirst);
    expect(result).toContainEqual(expect.objectContaining({ type: 'statusRemoved', statusId: T('seal'), reason: 'expired' }));
    expect(b.queryCommands('t').skills.find(skill => skill.skillId === 'test.spell')?.canExecuteNow).toBe(true);
    expect(round(b, { t: use('test.spell', 's') })).toContainEqual(expect.objectContaining({ type: 'damage', sourceId: 't' }));
  });

  it.each([{ type: 'attack', target: 's' } as const, use('test.art', 't')])(
    '截流期间仍可执行 $type', command => {
      const { b } = setup('hetu', ['water_open'], 1);
      b.unit('t').skills = ['test.art'];
      const events = round(b, { s: cmd('earth'), t: command });
      expect(events).toContainEqual(expect.objectContaining({ type: 'actionStart', unitId: 't', command }));
      expect(events).toContainEqual(expect.objectContaining({ type: 'statusRemoved', statusId: T('seal'), reason: 'expired' }));
    },
  );

  it('免疫控制仍能拦截截流的封技减益', () => {
    const { b } = setup('hetu', ['water_open'], 1);
    b.unit('t').passives = ['test.control_immune'];
    b.unit('t').skills = ['test.spell'];
    const events = round(b, { s: cmd('earth'), t: use('test.spell', 's') });
    expect(events).not.toContainEqual(expect.objectContaining({ type: 'statusApplied', statusId: T('seal') }));
    expect(events).toContainEqual(expect.objectContaining({ type: 'damage', sourceId: 't' }));
  });

  it('截脉减速独立于截流的当回合封技期限', () => {
    const { b } = setup('luoshu', ['seal_slow'], 1);
    b.applyStatus('s', T('mark.water'), 1);
    round(b, { s: cmd('earth') });
    expect(statusesOf(b.unit('t')).some(status => status.id === T('seal'))).toBe(false);
    expect(effectiveSpeed(b.unit('t'))).toBe(88);
    round(b);
    expect(effectiveSpeed(b.unit('t'))).toBe(100);
  });

  it('镇心遇到只封普攻时仍可正常净化队友', () => {
    const { b } = setup('hetu', ['self_cleanse'], 1);
    b.applyStatus('s', 'test.attack_seal', 3, 't');
    b.applyStatus('a', 'test.dot', 3, 't');
    expect(option(b, 'clarity')).toMatchObject({ canExecuteNow: true, selectableTargetIds: ['a'] });
    round(b, { s: cmd('clarity', ['a']) });
    expect(readMemory(b.unit('s'), 'tianyan_self_cleanse')).toBeUndefined();
    expect(statusesOf(b.unit('a')).some(status => status.id === 'test.dot')).toBe(false);
    expect(statusesOf(b.unit('s')).some(status => status.id === 'test.attack_seal')).toBe(true);
  });

  it('固定种子保留自净、双净和援护净化的战斗结果与回放', () => {
    const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
    const results = (['self', 'pair', 'pending', 'acted'] as const).map(scenario => {
      const self = scenario === 'self';
      const { input } = setup(scenario === 'pending' || scenario === 'acted' ? 'luoshu' : 'hetu',
        [self ? 'self_cleanse' : scenario === 'pair' ? 'clean_pair' : 'rescue'], 2);
      input.statusDefs!.push({ id: 'test.debuff', name: '减益', kind: 'test.debuff', category: 'debuff' });
      const b = createBattle(input);
      const target = self ? 's' : 'a';
      if (scenario === 'acted') b.unit(target).attrs.speed = 2000;
      if (scenario !== 'pair') b.applyStatus(target, 'test.skill_seal', 4, 't');
      b.applyStatus(target, 'test.dot', 3, 't');
      b.applyStatus(target, 'test.debuff', 4, 't');
      if (self) b.applyStatus('a', 'test.dot', 4, 't');
      const timeline = startReplayTimeline(b.state, input.statusDefs, b.log().length - 1);
      expect(option(b, 'clarity')?.selectableTargetIds).toEqual([target]);
      for (const unit of b.state.units)
        b.submit(unit.id, unit.id === 's' ? cmd('clarity', [target]) :
          unit.id === 'a' && (scenario === 'pending' || scenario === 'acted') ? { type: 'attack', target: 't' } : { type: 'defend' });
      const trace = replayRound(timeline, b.state, input.statusDefs, b.log().length - 1);
      b.lockAndResolve(trace.capture);
      const snapshot = b.snapshot();
      trace.finish(snapshot, b.log().length - 1);
      const removed = b.log().flatMap(event => event.type === 'statusRemoved' && event.reason === 'dispel' ? [event.statusId] : []);
      expect(removed).toEqual(scenario === 'pair' ? ['test.dot', 'test.debuff'] :
        scenario === 'acted' ? ['test.dot'] : ['test.skill_seal']);
      expect(replaySeeker(timeline)(timeline.frames.length).units).toEqual(combatV6Units(snapshot, input.statusDefs));
      return [scenario, hash(b.log()), hash(timeline), snapshot.rngState,
        hash(snapshot.units.map(unit => ({ attrs: unit.attrs, statuses: statusesOf(unit),
          resources: unit.resources, memory: unit.memory, cooldowns: unit.cooldowns })))];
    });
    expect(results).toMatchInlineSnapshot(`
      [
        [
          "self",
          "90617354a272e7cae16e12917b87cfa7bb7c625c0e5939a8065c52b0c59cc55c",
          "7d289619e52f36395c008c1e485699c54ea439465e14078a14d41a3c5f86d6c7",
          12,
          "76dadc0459ac9d0b9f1f009e0255c1dc389a12144cb7067f4bfa99714e3c6627",
        ],
        [
          "pair",
          "49b77533df50947e4351bf37bb380b8a73f49c540dbf56a60f80a2b01351c12b",
          "3a26ad10b1e30332b7d6dfc4557f0444ff41cfa1bd176afca29569368a97b0fb",
          12,
          "1bd925af396239cf2fe4f70ddd8002b86e6ce09d39ec79b48dffd01997032d13",
        ],
        [
          "pending",
          "f218e933a8866d849fe09bec1dd2fc7656fc96510a38a509bc163de48047f33b",
          "33db62615d2c3da99e706cee348cf9d0e0e8d4f907b785ce6a0bd31b2d38aacc",
          12,
          "c3d9973589fdd358e1362233f4207281c47325edb7637958059b8019b676b7b9",
        ],
        [
          "acted",
          "774cfcfff79637f456565146400012ecb8f67ba7e494603741fc586247096544",
          "0cdf9649df121d8745ee01d90dd58de0d4273e64b955dfd363d7ca8dc7470d85",
          12,
          "c9b1c93577a79886fed7f1821b615e3259c261525ca4fd6e7df1fc96d9272355",
        ],
      ]
    `);
  });

  it('解围在友方行动前解除截流，并触发炼神术的友方驱散联动', () => {
    const { input } = setup('luoshu', ['rescue'], 1);
    const manual = CHARACTER_MANUALS_V1.find(entry => entry.name === '炼神术')!;
    const { skills: [passive], statuses } = compileManualCombat(manual, 0.25);
    input.skills!.push(passive);
    input.statusDefs!.push(...statuses);
    input.units.find(unit => unit.id === 'a')!.passives = [passive.id];
    const b = createBattle(input);
    b.applyStatus('a', T('seal'), 1, 't');
    const events = round(b, { s: cmd('clarity', ['a']), a: { type: 'attack', target: 't' } });
    expect(events).toContainEqual(expect.objectContaining({ type: 'statusRemoved', statusId: T('seal'), unitId: 'a', reason: 'dispel' }));
    expect(statusesOf(b.unit('a')).some(status => status.kind === 'character_manual.lianshen.respite')).toBe(true);
    expect(readMemory(b.unit('s'), 'tianyan_rescue')).toBe(1);
  });

  it.each([{ twoWounded: true, expected: [204, 204] }, { twoWounded: false, expected: [273] }])(
    '双泉先取整基础治疗，仅有两名伤员时分摊', ({ twoWounded, expected }) => {
      const { b } = setup('hetu', ['divided'], 1);
      b.unit('s').attrs.magicAtk = 511;
      b.unit('s').attrs.hp = 1000;
      if (twoWounded) b.unit('a').attrs.hp = 2000;
      b.applyStatus('s', T('mark.metal'), 1);
      const events = round(b, { s: cmd('water') });
      expect(events.filter(e => e.type === 'heal').map(e => e.amount)).toEqual(expected);
    },
  );

  it('固定种子保留凝露、归元和烬垒在法术命中后的结算与回放', () => {
    const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
    const traces = [
      { skill: 'water', nodes: ['divided'], wound: true, blocked: false, victory: false, oversizedShield: false },
      { skill: 'water', nodes: ['divided'], wound: false, blocked: false, victory: false, oversizedShield: false },
      { skill: 'water', nodes: ['divided'], wound: true, blocked: true, victory: false, oversizedShield: false },
      { skill: 'five_qi', nodes: [], wound: true, blocked: false, victory: true, oversizedShield: false },
      { skill: 'earth', nodes: ['concentrate', 'shield_cleanse'], wound: true, blocked: false, victory: false, oversizedShield: false },
      { skill: 'earth', nodes: ['concentrate', 'shield_cleanse'], wound: true, blocked: false, victory: false, oversizedShield: true },
    ].map(({ skill, nodes, wound, blocked, victory, oversizedShield }, index) => {
      const { input } = setup('hetu', nodes, 1);
      input.seed = 71 + index;
      input.statusDefs!.push({ id: 'test.long_dot', name: '较长的持续伤害', kind: 'test.long_dot', category: 'dot' });
      const b = createBattle(input);
      if (skill === 'five_qi') {
        round(b);
        storeMemory(b.unit('s'), TIANYAN_FACT.Generate, 1, 1, 2);
      } else b.applyStatus('s', T('mark.' + (skill === 'earth' ? 'fire' : 'metal')), 1);
      if (wound) {
        b.unit('s').attrs.maxHp = 8000;
        b.unit('s').attrs.hp = 1600;
        b.unit('a').attrs.hp = 2000;
      }
      if (blocked) b.applyStatus('t', 'buff.b', 3);
      if (victory) b.unit('t').attrs.hp = 1;
      if (skill === 'earth') {
        b.applyStatus('a', 'test.dot', 2, 's');
        b.applyStatus('a', 'test.long_dot', 4, 't');
      }
      if (oversizedShield) placeBarrierInstance(b.unit('a'), {
        id: 'tianyan.barrier.rampart', kind: 'tianyan.barrier.rampart', name: '烬垒',
        current: 900, remainingRounds: 3, sourceId: 's', appliedRound: 0,
      });
      const start = b.log().length;
      const timeline = startReplayTimeline(b.state, input.statusDefs, start - 1);
      for (const unit of b.state.units)
        b.submit(unit.id, unit.id === 's' ? cmd(skill) : { type: 'defend' });
      const trace = replayRound(timeline, b.state, input.statusDefs, b.log().length - 1);
      b.lockAndResolve(trace.capture);
      const snapshot = b.snapshot();
      trace.finish(snapshot, b.log().length - 1);
      expect(replaySeeker(timeline)(timeline.frames.length).units).toEqual(combatV6Units(snapshot, input.statusDefs));
      return [
        skill, snapshot.result?.winner ?? null,
        b.log().slice(start).flatMap(event => {
          if (event.type === 'heal') return [[event.targetId, event.amount]];
          if (event.type === 'barrierChanged') return [[event.unitId, event.after]];
          if (event.type === 'statusRemoved' && event.reason === 'dispel') return [[event.unitId, event.statusId]];
          return [];
        }),
        hash(b.log()), hash(timeline), snapshot.rngState,
      ];
    });
    expect(traces).toMatchInlineSnapshot(`
      [
        [
          "water",
          null,
          [
            [
              "a",
              204,
            ],
            [
              "s",
              204,
            ],
          ],
          "5f75183f28252c43c8db88640b2d1171f2e1de533d2eb8db3cff3aba2f93d39b",
          "75bb5929e1b4fe6804585833bb54dce250f7a094243d0acf77f67cef941e26b4",
          71,
        ],
        [
          "water",
          null,
          [],
          "6e45bbbfc8deaabd3c14803576bf799b2a1c3529dc42ad079756315f40ac3512",
          "f5eafdc8a0738b6e103c4dea3cf702ed54930d540ebd63e605f7cc5747beec89",
          72,
        ],
        [
          "water",
          null,
          [],
          "0afd5ca768d94680d885ce32dd4685cac264dd8074bf46d7f7d4216e827614ac",
          "0d25132586c6d2ebd0eb84f4c2137f622c9e46ed05c87d6f32f2b68da1ae4b95",
          73,
        ],
        [
          "five_qi",
          0,
          [
            [
              "s",
              312,
            ],
            [
              "a",
              312,
            ],
          ],
          "c73389eed36d10f6661070bc86bff1c1b81d4cbb37343e196e025794b0057ded",
          "fd0f292eef82a3eacc15d8d4434a0b51676ebae870e48c45064e75fa46f8542d",
          74,
        ],
        [
          "earth",
          null,
          [
            [
              "a",
              595,
            ],
            [
              "a",
              "test.long_dot",
            ],
          ],
          "1a69cdfff26f78d1cf08f527e7d3cc56fd7712aff1ebd3735df82368496dcedf",
          "4a042eea83b4901f362fb5f574994f4c226f8cfb6aeb10266bcbad51ba61d02e",
          75,
        ],
        [
          "earth",
          null,
          [],
          "6961fa0fb46e28edf63dd41c20780806e19b53b2ede2b95e330b0499477a53c5",
          "54b1304c27bd1f2b59719d6acbe386b67af4aadb605132c4b659004c124f5a08",
          76,
        ],
      ]
    `);
  });

  it('并生先取整再分摊，转润在恢复战局后仍排除已失去滋荣的原受术者', () => {
    const { b, input } = setup('hetu', ['transfer_tick', 'regrow_extra'], 1);
    b.unit('s').attrs.magicAtk = 519;
    b.unit('s').attrs.hp = 1000;
    b.unit('a').attrs.hp = 2000;
    b.unit('a').skills = ['test.dispel_regrowth'];
    b.applyStatus('s', T('mark.metal'), 1);
    round(b, { s: cmd('water') });
    const first = round(b, { s: cmd('wood') });
    expect(first.filter(e => e.type === 'heal').map(e => [e.targetId, e.amount])).toEqual([['s', 153], ['a', 91]]);
    const restored = restoreBattle(input, b.snapshot(), [...b.log()]);
    restored.unit('s').attrs.hp = restored.unit('s').attrs.maxHp;
    const second = round(restored, { a: use('test.dispel_regrowth', 'a') });
    expect(second).toContainEqual(expect.objectContaining({ type: 'statusRemoved', statusId: T('regrowth'), unitId: 'a', reason: 'dispel' }));
    expect(second.filter(e => e.type === 'heal')).toEqual([]);
  });

  it('固定种子保留滋荣的即时首跳、轮末双跳和转润回放', () => {
    const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
    const summaries = ['regular', 'immediate', 'redirect', 'dispel'].map((mode, index) => {
      const pair = mode === 'redirect' || mode === 'dispel';
      const { input } = setup('hetu', pair ? ['transfer_tick', 'regrow_extra'] : mode === 'immediate' ? ['first_tick'] : []);
      input.seed = 841 + index;
      input.ruleset = daoyouRulesetV6;
      const restoreSkill = 'test.restore_for_redirect';
      input.skills!.push({ id: restoreSkill, name: '回满气血', tags: ['support'],
        targeting: { side: 'ally', count: 2 }, effects: [{ type: 'heal', power: 20000, includeHealPower: false }] });
      const ally = input.units.find(unit => unit.id === 'a')!;
      input.units.push({ ...ally, id: 'b', skills: [restoreSkill] }, { ...ally, id: 'c' });
      let battle = createBattle(input);
      battle.unit('s').attrs.magicAtk = 519;
      battle.unit('s').attrs.hp = 1000;
      battle.unit('a').attrs.hp = 2000;
      battle.unit('a').skills = ['test.dispel_regrowth'];
      if (mode === 'redirect') {
        battle.unit('b').attrs.hp = 2500;
        battle.unit('c').attrs.hp = 3000;
      }
      battle.applyStatus('s', T('mark.' + (pair ? 'metal' : 'water')), 1);
      const timeline = startReplayTimeline(battle.state, input.statusDefs, battle.log().length - 1);
      const play = (commands: Record<string, Command> = {}) => {
        for (const unit of battle.state.units) if (isStanding(unit))
          battle.submit(unit.id, commands[unit.id] ?? { type: 'defend' });
        const trace = replayRound(timeline, battle.state, input.statusDefs, battle.log().length - 1);
        battle.lockAndResolve(trace.capture);
        trace.finish(battle.snapshot(), battle.log().length - 1);
      };
      if (pair) play({ s: cmd('water') });
      const start = battle.log().length;
      play({ s: cmd('wood') });
      battle = restoreBattle(input, JSON.parse(JSON.stringify(battle.snapshot())), [...battle.log()]);
      if (mode === 'redirect') play({ b: use(restoreSkill, 's', 'a') });
      else if (mode === 'dispel') play({ b: use(restoreSkill, 's'), a: use('test.dispel_regrowth', 'a') });
      else play();
      play();
      const snapshot = battle.snapshot();
      expect(hash(replaySeeker(timeline)(timeline.frames.length).units)).toBe(hash(combatV6Units(snapshot, input.statusDefs)));
      return [mode, battle.log().slice(start).flatMap(event => {
        if (event.type === 'heal') return [[event.targetId, event.amount]];
        if (event.type === 'roundEnd') return [['roundEnd', event.round]];
        if ((event.type === 'statusApplied' || event.type === 'statusRemoved') && event.statusId === T('regrowth'))
          return [[event.type, event.unitId]];
        return [];
      }), hash(battle.log()), hash(timeline), snapshot.rngState];
    });
    expect(summaries).toMatchInlineSnapshot(`
      [
        [
          "regular",
          [
            [
              "statusApplied",
              "s",
            ],
            [
              "roundEnd",
              1,
            ],
            [
              "s",
              153,
            ],
            [
              "roundEnd",
              2,
            ],
            [
              "s",
              153,
            ],
            [
              "statusRemoved",
              "s",
            ],
            [
              "roundEnd",
              3,
            ],
          ],
          "af18091ea9482593d05fe949e9b9722c8924297924c414148f79cba4660eadd8",
          "3fd6b8a5ae47a6665da25880b421839053273b514ccb54bf9541ab804dfd95df",
          3663132467,
        ],
        [
          "immediate",
          [
            [
              "statusApplied",
              "s",
            ],
            [
              "s",
              153,
            ],
            [
              "roundEnd",
              1,
            ],
            [
              "roundEnd",
              2,
            ],
            [
              "s",
              153,
            ],
            [
              "statusRemoved",
              "s",
            ],
            [
              "roundEnd",
              3,
            ],
          ],
          "2d003f13d981dc1a1a0c62f8429ec02d0dd14a58916e04ab39c938a35c9a33ed",
          "404765427116a26c9d00b94be402b07231bda1354cdfd0d99870eeddb8ae50fd",
          3663132468,
        ],
        [
          "redirect",
          [
            [
              "statusApplied",
              "s",
            ],
            [
              "statusApplied",
              "a",
            ],
            [
              "roundEnd",
              2,
            ],
            [
              "s",
              153,
            ],
            [
              "a",
              91,
            ],
            [
              "s",
              8572,
            ],
            [
              "a",
              7909,
            ],
            [
              "roundEnd",
              3,
            ],
            [
              "b",
              153,
            ],
            [
              "statusRemoved",
              "s",
            ],
            [
              "c",
              91,
            ],
            [
              "statusRemoved",
              "a",
            ],
            [
              "roundEnd",
              4,
            ],
          ],
          "661ca0da7777e9525d351edd34f6760b5b3e57c25654520d33f7fdba6951edd9",
          "037fe68299f973bb18a74809b8803e0122c4f535ff4c8729182696786336c93a",
          567895316,
        ],
        [
          "dispel",
          [
            [
              "statusApplied",
              "s",
            ],
            [
              "statusApplied",
              "a",
            ],
            [
              "roundEnd",
              2,
            ],
            [
              "s",
              153,
            ],
            [
              "a",
              91,
            ],
            [
              "statusRemoved",
              "a",
            ],
            [
              "s",
              8572,
            ],
            [
              "roundEnd",
              3,
            ],
            [
              "statusRemoved",
              "s",
            ],
            [
              "roundEnd",
              4,
            ],
          ],
          "b84026d47746e4332e122facd8daf5058b0db18dbb96fa5f9ea5556a4ccf788b",
          "5a40b0efa27aea36657b4fd0ff0c4487c54b3726f43c32b0db7ec808e5fdf55e",
          567895317,
        ],
      ]
    `);
  });

  it('拒护精确扣减第一面有实际盾耗的新盾，后续护盾正常创建', () => {
    const { b, input } = setup('luoshu', ['refuse'], 1);
    const statuses = input.statusDefs!;
    b.unit('t').skills = ['test.new_barriers'];
    b.applyStatus('s', T('mark.fire'), 1);
    const start = b.log().length;
    const timeline = startReplayTimeline(b.state, statuses, start - 1);
    for (const unit of b.state.units) if (isStanding(unit)) {
      b.submit(unit.id, unit.id === 's' ? cmd('water') :
        unit.id === 't' ? use('test.new_barriers', 't') : { type: 'defend' });
    }
    const trace = replayRound(timeline, b.state, statuses, b.log().length - 1);
    b.lockAndResolve(trace.capture);
    const snapshot = b.snapshot();
    trace.finish(snapshot, b.log().length - 1);

    expect(b.log().slice(start).flatMap(event => {
      if (event.type === 'barrierChanged') return [[event.barrierId, event.after]];
      if ((event.type === 'statusRemoved' || event.type === 'statusApplied') && event.statusId === T('refuse'))
        return [[event.type, event.statusId]];
      return [];
    })).toMatchInlineSnapshot(`
      [
        [
          "statusApplied",
          "tianyan.status.refuse",
        ],
        [
          "test.barrier.2",
          2,
        ],
        [
          "statusRemoved",
          "tianyan.status.refuse",
        ],
        [
          "test.barrier.180",
          117,
        ],
        [
          "test.barrier.200",
          200,
        ],
      ]
    `);
    expect(snapshot.rngState).toMatchInlineSnapshot(`12`);
    expect(replaySeeker(timeline)(timeline.frames.length).units).toEqual(combatV6Units(snapshot, statuses));
    expect(statusesOf(b.unit('t')).some(status => status.id === T('refuse'))).toBe(false);
  });
});
