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
import { chooseTianyanDefault } from '../combat/auto-tianyan.js';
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
    id: 'test.spell', name: '测试神通', tags: ['spell'],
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
        tags: p.unitTags,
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
    expect(preview([], 'fire', 'water')?.effects.join('')).toContain('25%');
    expect(preview([], 'earth', 'wood')?.effects.join('')).toContain('12%');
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
          "468d0166a19106c564c7aa3c4b44955838bd81828b39cda2bdd94fa7df00bd19",
          "114d94ce6331d4db4441271e7495286c9ce9f792dc4aef0b7e5995ccdf182104",
          12,
        ],
        [
          "3ebec564321662ed2edcff6c193fac21897048acc21634304c7c5bd10a393c1e",
          "ad2cc64f13fe4d0bed51b349ce43fe406f8ff6da9613f884ad1ddb83a2154342",
          12,
        ],
        [
          "3c310c6dddeb7ebc2a2c32724640845ea8cb4029207a3e6639bbcb2d5d0521ae",
          "0b6788ca78c15fdf4f69a599af6cd568f753cf72f47226f63c53ee741b9fd700",
          12,
        ],
        [
          "a63e4fb66acdf5d2bdb0e372213e241558ae730f38ff14355902ffc378db224b",
          "d1f4fc539ce0b9895147743c7228a0c9e246dacf88661cce9d67807ba5483a99",
          12,
        ],
        [
          "a063db2643a9d29bf6872dc53e8029b158b68e3d950b0fa9034f6c6d4cda35db",
          "0d913dbda986b01d9941241aa538fd610b1faf77d99ea0f8abbcdfd72ab051ff",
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
        "1fb384236a96b08a5e3f48e8921a0a73c0ad41547d1a0790db45b1d8e03a658e",
        "da38794b13cd9dd528d6c76409c5853d48fdc067bb9a16bcb3020f066b7173bb",
        12,
      ]
    `);
    expect(b.log().filter(event => event.type === 'statusRemoved' && event.statusId === T('weaken')))
      .toContainEqual(expect.objectContaining({ unitId: 't', reason: 'consumed' }));
    expect(replaySeeker(timeline)(timeline.frames.length).units).toEqual(combatV6Units(b.snapshot(), input.statusDefs));
  });

  it.each([[20, 2, 1], [60, 3, 1], [89, 3, 1], [90, 3, 3], [120, 3, 3], [180, 3, 3]])(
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
    expect(option(wildfire, 'fire')?.targetCount).toBe(6);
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
    expect(damage(events).map(hit => hit.amount)).toEqual([874, 583, 583, 583, 583]);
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
    expect(b.unit('s').attrs.mp).toBe(10000 - 60);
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
    expect(target.attrs.hp).toBe(hp - 999);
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
          "e3dea62d901d8e078169410b449d3ea20da3d681ec2ea28495c65562f01acf48",
          "19f866bbe92678cad3b70514c147fe7f02852c88815bb9ae8e428c2133bd4d4b",
          567897652,
        ],
        [
          "overcome",
          null,
          "afa6800ac7817466512b0a16a02d3f025ec7b4e8b9a9811f2998256a1aa4a97b",
          "b350f53e0e02490c1e666f1508471bdcefb6ad70379ba685cee171583475ccfa",
          1831568993,
        ],
        [
          "both",
          null,
          "bd4c6ef4b3b35805ab2d96e42a616d2eb700e7177ab1bbd7df203c2ba894312e",
          "940a1d1c537a7bfc3516651ac84ee80aabee31fd350de8720239732d9e90e753",
          567897654,
        ],
        [
          "blocked",
          null,
          "8716fa0aed4b44080b64bffc082e91987306dc11b85bead20e43646e4a9dd712",
          "e9f613fa0e7cedd127c1f4753d3604940fb72e3ddeb079e5295bde1b61bb45ae",
          3182,
        ],
        [
          "victory",
          0,
          "53da28fcac6b4f81df4a6c7ecb94d0fe826f5335a28cea5a97e455590e6c7640",
          "cd44f4773ecaf797e505ca12df2ff5b6eaced4f54f8f4582d97e97073a6db5ac",
          1831568996,
        ],
        [
          "reflected",
          null,
          "3159ec6d2de53518b7e25313ceb922ad0a32452dbcdce695495b67c9f39cc2e4",
          "76c1f4f162937f855509070a04748ce24d22acf9163570e5eed1ad192c40e052",
          567897657,
        ],
      ]
    `);
  });

  it.each([false, true])('连续相生从第二次半额、第三次全额，断链重计（天人 %s）', heaven => {
    const { b, input } = setup('hetu', heaven ? ['wood_open', 'heaven'] : ['wood_open'], 3);
    const preview = (skill: string) => withCombatV6SkillPreviews(b.snapshot(), input.skills!, input.statusDefs!,
      b.queryCommands('s')).skillPreviews?.[S(skill)]?.effects.join('');
    round(b, { s: cmd('fire') });
    expect(preview('earth')).toContain(heaven ? '20%' : '11%');
    const second = damage(round(b, { s: cmd('earth') }));
    expect(second).toHaveLength(3);
    expect(preview('metal')).toContain(heaven ? '40%' : '22%');
    const third = damage(round(b, { s: cmd('metal') }));
    expect(third).toHaveLength(2);
    expect(third[1].amount).toBeGreaterThan(second[1].amount);
    round(b);
    expect(damage(round(b, { s: cmd('water') }))).toHaveLength(3);
    expect(preview('wood')).toContain(heaven ? '20%' : '11%');
  });

  it('衍法扩面仅前两席缚速，执衡连续相生不追击', () => {
    const { b } = setup('hetu', [], 6);
    expect(damage(round(b, { s: cmd('wood') }))).toHaveLength(3);
    expect(b.state.units.filter(unit => statusesOf(unit).some(status => status.id === T('bind')))).toHaveLength(2);
    expect(option(b, 'fire')?.targetCount).toBe(6);
    const { b: control } = setup('luoshu', [], 6);
    expect(damage(round(control, { s: cmd('wood') }))).toHaveLength(2);
    expect(damage(round(control, { s: cmd('fire') }))).toHaveLength(5);
    expect(damage(round(control, { s: cmd('earth') }))).toHaveLength(2);
  });

  it('首目标倒地后不转移追击，下一回合仍按第三次相生结算', () => {
    const { b, input } = setup('hetu', ['wood_open'], 3);
    round(b, { s: cmd('fire') });
    b.unit('t').attrs.hp = 1;
    const events = round(b, { s: cmd('earth') });
    expect(damage(events)).toHaveLength(2);
    expect(events.some(e => e.type === 'mechanicTriggered' && e.mechanicId === 'tianyan.heaven')).toBe(false);
    const preview = withCombatV6SkillPreviews(b.snapshot(), input.skills!, input.statusDefs!, b.queryCommands('s'));
    expect(preview.skillPreviews?.[S('metal')]?.effects.join('')).toContain('22%');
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
            407,
            336,
            336,
          ],
          "2835794f68e041d48777be1ba497094e31890420761ecafc189c36bc897602bc",
          "df397aa6e69269117c19ace38c530198e524e0a271424d90b3c0d0ec082cb8ff",
          1199731035,
        ],
        [
          "fire",
          [
            490,
          ],
          "69eda4112a22134ff046c1612327d9966e3704e5dbe1b91b6d9fd2879062b1ad",
          "b6570777ff62c0ba32a581ea8f7a57069ee3ff4b7552f530375349079f3e5496",
          1831566706,
        ],
        [
          "fire",
          "flare",
          [
            430,
            332,
            342,
            398,
            298,
          ],
          "e623101bc895553eed7554fd6b460ad43d23b60a3f000acbc00f67d30720b0fb",
          "ac10a58c206041628247cab3f5502c10d09a1ecb7adf03a82d4f016941cfc5c6",
          567895367,
        ],
        [
          "fire",
          "field",
          [
            453,
            357,
          ],
          "e8329b029440bf62acd55cc3b4f32927873425c01ca4c0357c4437aeece93705",
          "80e710df42527e59a9fda1f0b1575a67798f189b6c0c5e904e2450346bb2d0d3",
          3663132521,
        ],
        [
          "water",
          [
            481,
            377,
            359,
          ],
          "8cd00f32b28072e18fada0b6fbefa1df13fc6b698f89ac7fd552c5aa8c899fd8",
          "f9af9ca53449b6519a4133df74822f34d1e0e8d9aa7cae7364265fe9b3315ef8",
          1199731039,
        ],
        [
          "water",
          "focus",
          [
            781,
          ],
          "aae3d43c2afb13fef25247cbbdb9bc6cdf34d3c0df3d59083979c130508fd431",
          "4c1db4c96561e037ef00eb9fad96134a05e859d0ce7d3769e65a32c38445893e",
          1831566710,
        ],
        [
          "metal",
          "split",
          [
            694,
            488,
          ],
          "cd4bb08ae01f2ccb33f36cd43ea94435effbd60fb9946826fa0ba0af3e4118e4",
          "5daa87b2be10023c227cfa4ff6b0e2f5867047bd3b66ee5e9d105e8f6af1d21c",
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
          "9b549218c643b1686f9e8e6fde2b3033d89c0838fe0e81d986d7f54ce48af545",
          "8856e45ac8f8865f587d719202de0f494ff160d8fb778faa47efa2f53c7a8c75",
          1199736244,
        ],
        [
          "extend",
          "metal",
          9910,
          null,
          0,
          "3a325f0038399c0c04c6d1538c9b514902db81455429849c71b7efa597e81aac",
          "8187027a24d175b883799678e817c5462138fef2853e09244bcfecce151bfd7d",
          3663137728,
        ],
        [
          "dispel",
          "metal",
          9910,
          null,
          1,
          "d2cd8b2dd9a9f737367cee53839760ef874bbe9202c3106bd2b92668c2a388af",
          "0c587c5e572953a4bea6b002cc070157c41ce4e326e6528280d1f328a9438407",
          1831571916,
        ],
        [
          "barrier",
          "metal",
          9910,
          null,
          0,
          "79167cc5248fbe4c2c6663fcb023a391541c647c64cbba1c72c037ac5bab96c3",
          "11542329ac92cac25a57724dc9e6ec36e134adba4fac02d7675dd34dd1c021b6",
          1831571917,
        ],
        [
          "rage",
          "water",
          9898,
          135,
          0,
          "4c486872c86c350e33296b6df404685d4f967ccbbbcd9415412a73000cfec893",
          "719e104e9e22c140c0f37c8bb70053b02a0df9066586923c45a3acfae4289d6a",
          1199736248,
        ],
        [
          "late",
          "water",
          9898,
          null,
          0,
          "70a85b9406c7cef897d19f133482fb580d520d2523cbb248583204ff29d74982",
          "85d74087070df8dc29453e8e70c0c587ed21a41044bddbe81c4953dbdf3b1724",
          1199736249,
        ],
        [
          "retain",
          "fire",
          9898,
          null,
          0,
          "a51688b62e1a40596ec2f9100d9ce9609a773fe1a12c2d840b648a381e33c199",
          "21e72e1777256e20e70f41861ff06b2a9d5e00a14d41587f41494b0829903be8",
          1199736250,
        ],
        [
          "control",
          "fire",
          9900,
          null,
          0,
          "3b60f608293be28832f5e732ea5101390cd2056345ad92d0562947cb6872afe7",
          "cc22e86aa4df54735bf5cf6cdf37ff34024bbfa3e1741912501e47d158c1581a",
          1831571921,
        ],
        [
          "invoked",
          "wood",
          9886,
          null,
          0,
          "f5261599dbc5b5acb59c35b74b1ac562494c1f1edf997414670ed28f978a06f7",
          "1b23a20cc6b41a1ecd3bb0e9df327085ae0a0908a1344245e94f02dd45c96aae",
          1199736252,
        ],
        [
          "intercepted",
          "metal",
          9910,
          null,
          0,
          "534e2b5e5587de51df169c309ddc156805555b93c715e87c0b9449286e528e3a",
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
    expect(b.unit('t').attrs.hp).toBe(10000 - 762);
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

  it.each([{ nodes: ['exposed'], remaining: 130 }, { nodes: ['break_wall', 'strip_shield'], remaining: 0 }])(
    '断枝保留关联状态直到实际破盾，经脉破盾不透支气血', ({ nodes, remaining }) => {
      const { input } = setup('luoshu', nodes, 1);
      const wardId = 'test.status.spell_ward';
      const skill: SkillDef = { id: 'test.skill.spell_ward', name: '法术护盾', targeting: { side: 'self' }, tags: ['support'],
        effects: [{ type: 'applyStatus', statusId: wardId, duration: 3, self: true,
          afterApplied: [{ type: 'applyBarrier', id: wardId, kind: wardId, name: '法术护盾',
            power: 1300, fixedBase: true, duration: 3, linkToAppliedStatus: true, damageKinds: ['spell'] }] }] };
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
      expect(damage(events).map(hit => hit.amount)).toEqual([ordinaryDefense ? 754 : 719]);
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
          "2ec2351a3508a115203144deaf536d732e7eb62c5ad3029ab512bdaf1f982b5b",
          "683ebc7f95f7b1f6147537d928f09f4cfb2767af6e6760f279c38bceffc551ae",
          12,
          "97a537e6cdc641fa0d7c78f6862387be66c8a2d978aeeb1fc053fb11c2585a16",
        ],
        [
          "pair",
          "cb338c56459bac9c6ef256dd201ae48776c3f50ea74a37e5552a3258199865a9",
          "89a5e9f55b38e1ebcb0ea9d6d770054e1bc923c8f472d0b427717fd1107aa19a",
          12,
          "4937c42fae4c83350016811d63715d8135e1d1e95bf85f9c70c7c5a14736d99a",
        ],
        [
          "pending",
          "95e55f942b2a37b3fe5d42414d09b0804fb4a0953a3ea3868ae65f1e9f5e17cc",
          "195eb74c39d9da5b91cd1750f6fae413aecf566ffda767323fe12018dc4f6a26",
          12,
          "f05ef9102fc72c8f35cc0480175dae521307fc53ef5b08dae737a738c2bcbabe",
        ],
        [
          "acted",
          "cceacd23b1e692cf9e2c4f6bd65f04ed040743d33b81b6a7b2a0856b067252de",
          "c21c6301a2a6f0c36eca361c0a328e86ca4f0ed2d3681149c99c31025b8620c0",
          12,
          "7b6fe14798936a4c2c17cbcfcacab0596a313aa873ddeea7b71bf41c547a0e0b",
        ],
      ]
    `);
  });

  it('自动解围只救尚未行动的友方，满血也能解封', () => {
    const { b, input } = setup('luoshu', ['rescue'], 1);
    b.applyStatus('a', T('seal'), 1, 't');
    const options = b.queryCommands('s', 'current');
    const choose = (pending: string[]) => chooseTianyanDefault(b.state, b.unit('s'), options,
      new Map(input.skills!.map(skill => [skill.id, skill])),
      new Map(input.statusDefs!.map(status => [status.id, status])), new Set(pending));
    expect(choose(['a'])).toEqual(cmd('clarity', ['a']));
    expect(choose([])).not.toMatchObject({ skillId: S('clarity') });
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
          "f7e7883562bf19b51d4000250cb8dcfb308717482ffb760f53b1a2e8cd5c64ac",
          "3ab2f47adafba3d76beec43be688718de3a580547e5266ab2cb0e757d8b3bf34",
          71,
        ],
        [
          "water",
          null,
          [],
          "ae2d5fceadf2e9f27ce384a4c528c3328278713482111385b9e6bb3028ffeb12",
          "03cd1406ad32f2f0ba637fcb849b10f30bd6e07fa0d61f6ac01674b4f112f96b",
          72,
        ],
        [
          "water",
          null,
          [],
          "59d71dd1129a2e6c703b0ef047490cd740bb2882aa1d21f242096a921a4d1e89",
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
          "ef421d2cfcfc64b4270cda07f0a1ae9a0621b068fb3c50a7b1b3b2e6c83c8dc5",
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
          "39e4f3d50d4e7938b3a92c1f2f53a5636b22e893e1765600a6290cb2c7c345ff",
          "d48a390f1233e00a9707a9538c5288944c87e2c576b463ea981e973ea8cf1335",
          75,
        ],
        [
          "earth",
          null,
          [],
          "df241b2e9142d80b4769c6675cc365440f5badd4595fd5b323d9fb02ac1202f6",
          "912d17f528bd5b0d9162838570805dd51191fd1cf0ccb3a3a4f197d18774b63b",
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
        targeting: { side: 'ally', count: 2 }, effects: [{ type: 'heal', power: 20000 }] });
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
          "7e95b615362b0e7fa9ee1158c4ceff00715f9db44d869ad646c66093c3636bbe",
          "f706022339929394bb1bb9a763158336fb0d1531772621adf1fc638142102555",
          1199730984,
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
          "8b71817acfa2a5bcb6f382618a915d56b9c01d7aeb03f539595c11d1850bc15e",
          "3e657e8142ecbf1ed87177cfbd9308fb0c3def86bba322d1f7cb0b30f1118408",
          1199730985,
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
          "8219009e67923328ee0635498dfa1e6c5e041259bfff6a820ca7d205afb69dfa",
          "07a540038dcb82b5297274897b7dd257028ec4c9b3ead568910e22c2118c739d",
          4231026942,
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
          "5b42fe7b32fa618db148edc7d35b9ac00a95e2fdc92f385e7177fa00e996b8fc",
          "72c69339bcc9590710250cf07ce59703ed011ddfe46e67a3247999eb0f298151",
          4231026943,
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
