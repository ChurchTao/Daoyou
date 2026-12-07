import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBattle, restoreBattle } from '@daoyou/combat-core/session';
import { SeededRng } from '@daoyou/combat-core/rng';
import { type Command, type SkillDef } from '@daoyou/combat-core/types';
import { createDaoyouRuleset } from '../combat/daoyou/index.js';
import { COMBAT_V6_CHARACTER_BUILD_VERSIONS as versions } from '@daoyou/game-domain/combat';
import { createEmptySectCombatProgressV6 } from './build-state.js';
import { compileSectDefinitionV6 } from './compiler.js';
import { YOUDU_V6_DEFINITION as definition } from '@daoyou/game-content/sects/youdu';
import { DAO_EQUIPMENT_ARTS_V1 } from '@daoyou/game-content/equipment/special';
import { BEAST_SKILLS, BEAST_STATUS_DEFS } from '@daoyou/game-content/beasts';

const S = (x: string) => `youdu.skill.${x}`;
const T = (x: string) => `youdu.status.${x}`;
const skill = (x: string, target = 't'): Command => ({ type: 'skill', skillId: S(x), targets: [target] });
function setup(nodeNames: string[] = [], pathName = 'soul_judge', enemyCount = 3) {
  const path = definition.paths.find(p => p.id === `youdu.path.${pathName}`)!;
  const selected = nodeNames.map(name => path.nodes.find(n => n.name === name && !n.automatic)!);
  const last = Math.max(0, ...selected.map(n => n.layer));
  const chain = Array.from({ length: last }, (_, i) => selected.find(n => n.layer === i + 1) ?? path.nodes.find(n => n.layer === i + 1 && n.slot === 2)!);
  const progress = createEmptySectCombatProgressV6('youdu', path.id, Object.fromEntries(definition.methods.map(m => [m.id, 180])));
  progress.meridianDepth = 7;
  progress.meridianLoadouts.find(l => l.pathId === path.id)!.nodeIds = chain.map(n => n.id);
  const result = compileSectDefinitionV6({ definition, progress, characterLevel: 180 });
  if (!result.ok || result.projection.diagnostics.some(d => d.code === 'MERIDIAN_CONNECTION_INCOMPLETE')) throw new Error(JSON.stringify(result));
  const p = result.projection;
  const dispel: SkillDef = { id: 'test.cleanse', name: '解毒', tags: ['spell'], targeting: { side: 'ally' }, effects: [{ type: 'dispel', categories: ['dot'] }] };
  const input = {
    seed: 19, versions, ruleset: createDaoyouRuleset({ formulas: { sealHitChance: () => 1, physicalHitChance: () => 1, fluctuationMin: 1, fluctuationMax: 1, physicalFluctuationMin: 1, physicalFluctuationMax: 1 } }),
    skills: [...p.skills, dispel, ...DAO_EQUIPMENT_ARTS_V1.map(a => a.skill)], statusDefs: p.statusDefs,
    units: [
      { id: 's', name: '幽都', side: 0 as const, kind: 'player' as const, level: 180,
        attrs: { hp: 100000, mp: 100000, speed: 1000, physicalAtk: 1000, physicalDef: 300 },
        tags: p.unitTags, skills: p.activeSkillIds, passives: p.passiveSkillIds, skillLevels: p.skillLevels, skillOverrides: p.skillOverrides,
        resources: [{ id: 'combat.resource.rage', name: '战意', current: 0, max: 150 }] },
      { id: 'a', name: '队友', side: 0 as const, kind: 'player' as const, level: 180, attrs: { hp: 100000, mp: 100000, speed: 500, physicalAtk: 1000, physicalDef: 300 }, skills: ['test.cleanse'] },
      ...Array.from({ length: enemyCount }, (_, i) => ({ id: i === 0 ? 't' : `t${i}`, name: '对手', side: 1 as const, kind: 'player' as const, level: 180,
        attrs: { hp: 100000, mp: 100000, speed: 10, physicalAtk: 1000, physicalDef: 300 }, skills: ['test.cleanse'] })),
    ],
  };
  return { b: createBattle(input), input, p };
}
type Battle = ReturnType<typeof setup>['b'];
function round(b: Battle, commands: Record<string, Command> = {}) {
  for (const u of b.state.units) if (!u.flags.downed && !u.flags.dead) b.submit(u.id, commands[u.id] ?? { type: 'defend' });
  b.lockAndResolve();
}
const status = (b: Battle, unit: string, id: string) => b.unit(unit).statuses.find(s => s.id === T(id));
const damage = (b: Battle, source = 's') => b.log().filter(e => e.type === 'damage' && e.sourceId === source).map(e => e.type === 'damage' ? e.amount : 0);

afterEach(() => vi.restoreAllMocks());

describe('幽都经脉触发与边界', () => {
  it('蚀骨只响应自己魂毒被驱散，不响应自然到期或其他施毒者', () => {
    const { b } = setup(['蚀骨']);
    b.applyStatus('t', T('poison'), 3, 's');
    round(b, { t: { type: 'skill', skillId: 'test.cleanse', targets: ['t'] } });
    expect(b.unit('t').attrs.hp).toBe(99100);
    const other = setup(['蚀骨']).b; other.applyStatus('t', T('poison'), 3, 'a');
    round(other, { t: { type: 'skill', skillId: 'test.cleanse', targets: ['t'] } });
    expect(other.unit('t').attrs.hp).toBe(100000);
    const expiry = setup(['蚀骨']).b; expiry.applyStatus('t', T('poison'), 1, 's'); round(expiry);
    expect(damage(expiry)).toHaveLength(1);
  });
  it('惊魂只在唯一幽都的首次滞魂咒生效，快照恢复不重置次数', () => {
    const base = setup(); round(base.b, { s: skill('pursuit') });
    const { b, input } = setup(['惊魂']); round(b, { s: skill('pursuit') });
    expect(damage(b)[0]).toBe(damage(base.b)[0] * 4);
    const restored = restoreBattle(input, b.snapshot(), [...b.log()]);
    round(restored, { s: skill('pursuit') }); expect(damage(restored).at(-1)).toBe(damage(base.b)[0]);
  });
  it('回合末毒死目标能触发封魂，状态添加顺序不影响结算', () => {
    for (const markFirst of [true, false]) {
      const { b } = setup(['封魂']);
      const mark = () => b.applyStatus('t', T('soul_flight'), 1, 's');
      const poison = () => b.applyStatus('t', T('poison'), 3, 'a');
      if (markFirst) {
        mark();
        poison();
      } else {
        poison();
        mark();
      }
      b.unit('t').attrs.hp = 1;
      round(b);
      expect(b.unit('t').flags.downed).toBe(true);
      expect(status(b, 't', 'soul_seal')?.remainingRounds).toBe(2);
      expect(status(b, 't', 'soul_flight')).toBeUndefined();
    }
  });
  it('引毒入魂以出手前的魂毒快照加成，不因第一刀附毒让第二刀增伤，也不触发群疗', () => {
    const { b } = setup(['引毒入魂'], 'poison_master'); b.unit('s').skills.push('dao_equipment.skill.diefeng'); b.unit('s').resources[0].current = 150; b.unit('a').attrs.hp = 50000;
    round(b, { s: { type: 'skill', skillId: 'dao_equipment.skill.diefeng', targets: ['t'] } });
    const hits = damage(b).slice(0, 2); expect(hits[0]).toBe(hits[1]); expect(status(b, 't', 'poison')).toBeDefined(); expect(b.unit('a').attrs.hp).toBe(50000);
  });
  it('噬魂夺生开场18、使用后36回合冷却，按敌方中毒与倒地人数额外减冷却', () => {
    const { b, input } = setup(['噬魂夺生'], 'poison_master');
    expect(b.queryCommands('s').skills.find(s => s.skillId === S('life_and_death'))!.cooldownRemaining).toBe(18);
    b.applyStatus('t', T('poison'), 3, 's'); b.unit('t1').flags.downed = true; b.unit('t1').attrs.hp = 0;
    round(b); expect(b.unit('s').cooldowns![S('life_and_death')]).toBe(15);
    const restored = restoreBattle(input, b.snapshot(), [...b.log()]);
    expect(restored.unit('s').cooldowns).toEqual(b.unit('s').cooldowns);
    b.unit('s').cooldowns![S('life_and_death')] = b.state.round; b.unit('t').statuses = []; b.unit('t1').flags.downed = false; b.unit('t1').attrs.hp = 100000;
    const castRound = b.state.round; round(b, { s: skill('life_and_death') }); expect(b.unit('s').cooldowns![S('life_and_death')]).toBe(castRound + 36);
  });
  it('生杀回血只按此次实际气血损失，排除护盾和过量伤害；驱散可驱散增益', () => {
    const { b } = setup(['噬魂夺生'], 'poison_master'); b.unit('s').cooldowns![S('life_and_death')] = 1; b.unit('s').attrs.hp = 50000; b.unit('t').attrs.hp = 10;
    b.unit('t').barriers.push({ id: 'b', kind: 'b', name: '护盾', current: 100, remainingRounds: 3, appliedRound: 1, sourceId: 't' });
    round(b, { s: skill('life_and_death') });
    // Sixth-layer 汲魂 in the legal prefix also heals 1080 on player death.
    expect(b.unit('s').attrs.hp).toBe(51090);
  });
  it('透魂只穿透高级毒性，不穿透鬼魂的异常免疫', () => {
    for (const enabled of [false, true]) for (const immunity of ['beast.advanced-poison', 'beast.ghost']) {
      const { input } = setup(enabled ? ['透魂'] : [], 'poison_master');
      const b = createBattle({ ...input, skills: [...input.skills, ...BEAST_SKILLS], statusDefs: [...input.statusDefs, ...BEAST_STATUS_DEFS] });
      b.unit('t').passives.push(immunity);
      round(b, { s: skill('wither') });
      expect(Boolean(status(b, 't', 'poison'))).toBe(enabled && immunity === 'beast.advanced-poison');
    }
  });
  it('无赦消耗80法力、替代涤魂；任意毒类异常使随机驱散增为2个，保护不可驱散状态', () => {
    for (const poisoned of [false, true]) {
      const { input, p } = setup(['摧形散法'], 'poison_master');
      expect(p.activeSkillIds).not.toContain(S('dispel'));
      const b = createBattle({ ...input, statusDefs: [...input.statusDefs, ...BEAST_STATUS_DEFS] });
      b.applyStatus('t', T('insight'), 5, 't'); b.applyStatus('t', T('revival'), 5, 't'); b.applyStatus('t', T('soul_chase'), 1, 't');
      if (poisoned) b.applyStatus('t', BEAST_STATUS_DEFS.find(s => s.kind === 'beast.poison')!.id, 3, 't');
      round(b, { s: skill('pardonless') });
      expect(b.unit('s').attrs.mp).toBe(99920);
      expect(b.log().filter(e => e.type === 'statusRemoved' && e.reason === 'dispel')).toHaveLength(poisoned ? 2 : 1);
      expect(status(b, 't', 'soul_chase')).toBeDefined();
    }
  });

  it('破妄只穿透法眼抗封，保留神魂自守；明心的法眼系数为0.85', () => {
    for (const ignore of [false, true]) {
      const { b, input } = setup(ignore ? ['破妄'] : []); input.ruleset.formulas.sealHitChance = () => 0.5;
      b.unit('t').passives.push('youdu.passive.soul_guard'); b.applyStatus('t', T('insight_strong'), 5, 't');
      const rolls = vi.spyOn(SeededRng.prototype, 'chance'); round(b, { s: skill('soul_seal') });
      const expected = 0.5 * 0.7 * (ignore ? 1 : 0.85);
      expect(rolls.mock.calls.some(([p]) => Math.abs(p - expected) < 1e-10)).toBe(true); rolls.mockRestore();
    }
    const { b } = setup(['明心']); round(b, { s: skill('insight', 's') }); expect(status(b, 's', 'insight_strong')).toBeDefined();
  });
});
