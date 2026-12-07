import { describe, expect, it } from 'vitest';
import { createBattle, restoreBattle } from '@daoyou/combat-core/session';
import { type Command, type LineupUnit, type SkillDef } from '@daoyou/combat-core/types';
import { healTakenFactor } from '@daoyou/combat-core/units';
import { createDaoyouRuleset } from '../combat/daoyou/index.js';
import { COMBAT_V6_CHARACTER_BUILD_VERSIONS as versions } from '@daoyou/game-domain/combat';
import { createEmptySectCombatProgressV6 } from './build-state.js';
import { compileSectDefinitionV6 } from './compiler.js';
import { LINGXIAO_V6_DEFINITION } from '@daoyou/game-content/sects/lingxiao';
// 单独验证节点机制，不让前置节点的战斗效果干扰数值断言。
const definition = structuredClone(LINGXIAO_V6_DEFINITION);
for (const path of definition.paths) path.requiresConnectedNodes = false;

const S = (id: string) => `lingxiao.skill.${id}`;
const T = (id: string) => `lingxiao.status.${id}`;
const R = (id = 'sword_intent') => `lingxiao.resource.${id}`;
const ruleset = { ...createDaoyouRuleset({ formulas: {
  physicalHitChance: () => 1, fluctuationMin: 1, fluctuationMax: 1, defendPhysicalFactor: 1,
  baseDamage: ({ source, target, coeff, power }) => Math.max(1, (source.attrs.physicalAtk - target.attrs.physicalDef) * coeff + power),
} }), deferredPlayerCommands: true };
function projection(path: 'guiyi' | 'zhanchen', nodes: string[] = [], depth = 6) {
  const progress = createEmptySectCombatProgressV6('lingxiao', `lingxiao.path.${path}`, Object.fromEntries(definition.methods.map(m => [m.id, 180])));
  progress.meridianDepth = depth as 6;
  progress.meridianLoadouts.find(l => l.pathId === progress.activePathId)!.nodeIds = nodes.map(n => `lingxiao.node.${path}.${n}`);
  const result = compileSectDefinitionV6({ definition, progress, characterLevel: 180 });
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  return result.projection;
}
function setup(path: 'guiyi' | 'zhanchen' = 'guiyi', nodes: string[] = [], extras: SkillDef[] = [], enemyKind: 'player' | 'npc' = 'player') {
  const p = projection(path, nodes, nodes.some(n => n.startsWith('7.')) ? 7 : 6);
  const source: LineupUnit = { id: 's', name: '剑修', kind: 'player', side: 0, level: 180,
    attrs: { hp: 10000, mp: 10000, speed: 100, physicalAtk: 1000, physicalDef: 0 },
    skills: [...p.activeSkillIds, ...extras.map(s => s.id)], passives: p.passiveSkillIds, skillLevels: p.skillLevels,
    skillOverrides: p.skillOverrides, tags: p.unitTags, resources: [...p.resources, { id: 'combat.resource.rage', name: '战意', current: 0, max: 150 }] };
  const input = { seed: 12, versions, ruleset, skills: [...p.skills, ...extras], statusDefs: p.statusDefs,
    units: [source, { id: 'ally', name: '队友', kind: 'player' as const, side: 0 as const, attrs: { hp: 10000, speed: 1, physicalAtk: 1000, physicalDef: 0 } },
      ...Array.from({ length: 6 }, (_, i): LineupUnit => ({ id: `t${i}`, name: '敌人', kind: enemyKind, side: 1, attrs: { hp: 100000, speed: 1, physicalAtk: 0, physicalDef: 100 } })),
      { id: 'pet', name: '召唤灵', kind: 'pet' as const, ownerId: 't0', side: 1 as const, attrs: { hp: 100000, speed: 1, physicalAtk: 0, physicalDef: 0 } }] };
  return { b: createBattle(input), input };
}
type Battle = ReturnType<typeof setup>['b'];
function round(b: Battle, command: Command = { type: 'defend' }, other: Record<string, Command> = {}) {
  for (const u of b.state.units) if (!u.flags.dead && !u.flags.downed) b.submit(u.id, u.id === 's' ? command : other[u.id] ?? { type: 'defend' });
  b.lockAndResolve();
}
const cast = (name: string, target = 't0'): Command => ({ type: 'skill', skillId: S(name), targets: [target] });
const attack: Command = { type: 'attack', target: 't0' };
const damage = (b: Battle, id = 't0') => b.log().filter(e => e.type === 'damage' && e.sourceId === 's' && e.targetId === id).map(e => e.type === 'damage' ? e.amount : 0);
const resource = (b: Battle, id = 'sword_intent') => b.unit('s').resources.find(r => r.id === R(id))!;

describe('无双流派基础能力和剑意门槛', () => {
  it('剑意倒地保留、复活继承，快照恢复仍无上限', () => {
    const kill: SkillDef = { id: 'kill', name: '击倒', tags: [], targeting: { side: 'enemy' }, effects: [{ type: 'fixedHit', power: 100000 }] };
    const revive: SkillDef = { id: 'revive', name: '复活', tags: [], targeting: { side: 'ally', includeDowned: true }, effects: [{ type: 'revive', hpRatio: 1 }] };
    const { b, input } = setup('guiyi', [], [kill, revive]); resource(b).current = 26;
    b.unit('t0').skills = ['kill']; round(b, { type: 'defend' }, { t0: { type: 'skill', skillId: 'kill', targets: ['s'] } });
    expect(b.unit('s').flags.downed).toBe(true); expect(resource(b).current).toBe(26);
    const restored = restoreBattle(input, JSON.parse(JSON.stringify(b.snapshot())), [...b.log()]);
    for (const session of [b, restored]) { session.unit('ally').skills = ['revive']; round(session, { type: 'defend' }, { ally: { type: 'skill', skillId: 'revive', targets: ['s'] } }); round(session, cast('triple')); }
    expect(resource(b).current).toBe(27); expect(restored.snapshot()).toEqual(b.snapshot()); expect(restored.log()).toEqual(b.log());
  });
  it('破军按剑意阈值改变溅射与保护规则', () => {
    for (const [layers, count] of [
      [10, 0],
      [11, 3],
      [17, 4],
    ] as const) {
      const { b } = setup('guiyi', ['7.2']);
      resource(b).current = layers;
      round(b, cast('triple'), { t1: { type: 'protect', target: 't0' } });
      const protection = b.log().filter((e) => e.type === 'protectTrigger');
      expect(protection.length > 0).toBe(layers < 11);
      if (count) {
        const dealt = b
          .log()
          .filter((e) => e.type === 'damage' && e.sourceId === 's');
        expect(dealt).toHaveLength(3 * (1 + count));
        expect(
          new Set(dealt.map((e) => (e.type === 'damage' ? e.targetId : ''))),
        ).toHaveLength(1 + count);
        const first = damage(b)[0];
        expect(dealt.slice(1, 1 + count)).toEqual(
          Array.from({ length: count }, () =>
            expect.objectContaining({ amount: Math.floor(first * 0.45) }),
          ),
        );
      }
    }
  });
});

describe('经典技能强化与代价', () => {
  it('气血技能在零法力时仍能施放', () => {
    for (const path of ['guiyi', 'zhanchen'] as const) {
      for (const [name, hpAfter] of [
        ['triple', 9000],
        ['waiting', 9500],
        ['formation', 9000],
      ] as const) {
        for (const mp of [0, 10000]) {
          const { b } = setup(path);
          b.unit('s').attrs.mp = mp;
          const option = b
            .queryCommands('s')
            .skills.find((skill) => skill.skillId === S(name))!;
          expect(option.costs.mp).toBe(0);
          expect(option.canExecuteNow).toBe(true);
          round(b, cast(name));
          expect(b.unit('s').attrs.hp).toBe(hpAfter);
          expect(b.unit('s').attrs.mp).toBe(mp);
          if (name === 'waiting') round(b);
          expect(damage(b).length).toBeGreaterThan(0);
          expect(b.unit('s').attrs.mp).toBe(mp);
        }
      }
    }
  });

  it('两名施法者的破绽独立保留；同类降疗不叠加，额外受疗增益仍生效', () => {
    const { input } = setup('zhanchen');
    const b = createBattle({ ...input, statusDefs: [...input.statusDefs, { id: 'healing', name: '受疗增益', kind: 'healing', healTaken: 1.2 }] });
    b.applyStatus('t0', T('wound'), 2, 's'); b.applyStatus('t0', T('wound'), 3, 'ally');
    b.applyStatus('t0', T('wound'), 2, 's');
    expect(b.unit('t0').statuses).toHaveLength(2);
    b.applyStatus('t0', 'healing', 5, 't0'); expect(healTakenFactor(b.unit('t0'))).toBeCloseTo(.84);
    round(b, attack, { ally: attack }); expect(damage(b)).toEqual([990]);
    expect(b.log().filter(e => e.type === 'damage' && e.sourceId === 'ally').at(-1)).toMatchObject({ amount: 990 });
    round(b); round(b); expect(b.unit('t0').statuses.filter(s => s.id === T('wound')).map(s => s.sourceId)).toEqual(['ally']);
  });
});

describe('装备、队伍与保护联动', () => {
  it('杀伐可由队友击倒触发，每回合最多成功一次，倒地及装备不符合三行条件均不能获取', () => {
    const kill: SkillDef = { id: 'kill_all', name: '击倒', tags: [], targeting: { side: 'enemy', mode: 'all' }, effects: [{ type: 'fixedHit', power: 200000 }] };
    let triggered = 0;
    for (let seed = 1; seed <= 12; seed++) {
      for (const [fire, downed] of [[true, false], [true, true], [false, false]]) {
        const { input } = setup('guiyi', ['4.2'], [kill]);
        const b = createBattle({ ...input, seed });
        if (fire) b.unit('s').tags.push('equipment.weapon_armor.metal_fire_wind');
        if (downed) { b.unit('s').flags.downed = true; b.unit('s').attrs.hp = 0; }
        b.unit('ally').skills = [kill.id];
        round(b, { type: 'defend' }, { ally: { type: 'skill', skillId: kill.id, targets: ['t0'] } });
        expect(resource(b).current).toBeLessThanOrEqual(1);
        if (!fire || downed) expect(resource(b).current).toBe(0);
        else triggered += resource(b).current;
      }
    }
    expect(triggered).toBeGreaterThan(0);
  });
  it('第七层旧左右选择映射中央，独立奖励不互斥', () => {
    for (const path of ['guiyi', 'zhanchen'] as const) {
      const left = projection(path, ['7.1'], 7), middle = projection(path, ['7.2'], 7), right = projection(path, ['7.3'], 7);
      expect(left).toEqual(middle); expect(right).toEqual(middle);
      expect(middle.panel.slice(-2)).toEqual(Array.from({ length: 2 }, () => ({ attr: path === 'guiyi' ? 'maxHp' : 'physicalAtk', mode: 'add', value: path === 'guiyi' ? 280 : 40 })));
    }
  });
});

describe('经脉附加效果不要求穿透护盾', () => {
  function shield(b: Battle) {
    b.unit('t0').barriers.push({ id: 'shield', kind: 'shield', name: '护盾', current: 1000000, remainingRounds: 10, sourceId: 't0', appliedRound: 1 });
  }
  it('翩鸿命中护盾仍驱散，被拦截时保留增益', () => {
    const guard = { id: 'hostile-guard', kind: 'hostile-guard', name: '拦截', interceptHostileAction: true };
    for (const intercepted of [false, true]) {
      const { input } = setup('zhanchen', ['2.1']);
      const b = createBattle({ ...input, statusDefs: [...input.statusDefs, guard] });
      if (intercepted) b.applyStatus('t0', guard.id, 5, 't0');
      shield(b); b.applyStatus('t0', T('clarity'), 5, 't0'); round(b, cast('shadow_strike'));
      expect(b.unit('t0').attrs.hp).toBe(100000);
      expect(b.unit('t0').statuses.some(s => s.id === T('clarity'))).toBe(intercepted);
    }
  });
});
