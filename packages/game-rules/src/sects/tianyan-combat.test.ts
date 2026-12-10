import { createBattle } from '@daoyou/combat-core/session';
import {
  type Command,
  type CreateBattleInput,
} from '@daoyou/combat-core/types';
import { isStanding, resourceOf } from '@daoyou/combat-core/units';
import { DAO_RAGE_RESOURCE_ID } from '@daoyou/game-domain/equipment';
import { TIANYAN_FACT, TIANYAN_SKILL_ID, tianyanMarkOf } from '@daoyou/game-content/sects/tianyan';
import { TIANYAN_V6_DEFINITION as definition } from '@daoyou/game-content/sects/tianyan';
import { COMBAT_V6_CHARACTER_BUILD_VERSIONS as versions } from '@daoyou/game-domain/combat';
import { describe, expect, it } from 'vitest';
import { daoyouRulesetV6 } from '../combat/daoyou/index.js';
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
    skills: p.skills,
    statusDefs: [
      ...p.statusDefs,
      { id: 'buff.a', name: '增益甲', kind: 'buff.a', category: 'buff' },
      { id: 'buff.b', name: '增益乙', kind: 'buff.b', category: 'buff', interceptHostileAction: true },
      { id: 'test.skill_seal', name: '技能封印', kind: 'test.skill_seal', category: 'control', isSeal: true, sealScope: 'skills' },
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

describe('天衍手游构筑', () => {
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
    expect(b.unit('s').statuses.find(status => status.id === 'test.skill_seal')).toBeUndefined();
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
    guarded.barriers.push({ id: 'test.barrier', kind: 'test.barrier', name: '测试盾', current: 2000,
      remainingRounds: 3, appliedRound: 1, sourceId: 't' });
    const full = guarded.attrs.hp;
    round(shielded, { s: cmd('five_qi') });
    expect(guarded.barriers).toHaveLength(0);
    expect(guarded.attrs.hp).toBe(full);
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

  it('镇世只在首目标存活时保印，回印单独处理击倒，镇世至 R+3 可再次触发', () => {
    const { b } = setup('luoshu', ['retain', 'control'], 3);
    b.applyStatus('s', T('mark.fire'), 1);
    round(b, { s: cmd('water') });
    expect(tianyanMarkOf(b.unit('s'))).toBe('fire');
    expect(b.unit('s').combatFacts?.[TIANYAN_FACT.ControlReady]).toBe(4);
    b.unit('t').attrs.hp = 1;
    round(b, { s: cmd('water') });
    expect(tianyanMarkOf(b.unit('s'))).toBe('fire');
    expect(b.unit('s').combatFacts?.[TIANYAN_FACT.ControlReady]).toBe(4);
    expect(b.unit('s').combatFacts?.tianyan_retain).toBe(1);
    round(b);
    round(b, { s: cmd('water', ['t1']) });
    expect(tianyanMarkOf(b.unit('s'))).toBe('fire');
    expect(b.unit('s').combatFacts?.[TIANYAN_FACT.ControlReady]).toBe(7);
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
});
