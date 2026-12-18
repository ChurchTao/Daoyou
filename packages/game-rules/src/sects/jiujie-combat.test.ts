import { createBattle } from '@daoyou/combat-core/session';
import type { Command, LineupUnit, StatusDef } from '@daoyou/combat-core/types';
import { healTakenFactor, placeBarrierInstance, statusesOf } from '@daoyou/combat-core/units';
import { JIUJIE_METHOD_ID, JIUJIE_PATH_ID, JIUJIE_SKILL_ID as Skill, JIUJIE_STATUS_ID as Status, JIUJIE_V6_DEFINITION } from '@daoyou/game-content/sects/jiujie';
import { COMBAT_V6_CHARACTER_BUILD_VERSIONS } from '@daoyou/game-domain/combat';
import { DAO_RAGE_RESOURCE_ID } from '@daoyou/game-domain/equipment';
import { describe, expect, it } from 'vitest';
import { daoyouRulesetV6 } from '../combat/daoyou/index.js';
import { createEmptySectCombatProgressV6 } from './build-state.js';
import { compileSectDefinitionV6 } from './compiler.js';

const cast = (skillId: string, ...targets: string[]): Command => ({ type: 'skill', skillId, targets });
const poison: StatusDef = { id: 'test.poison', kind: 'test.poison', name: '测试异常', category: 'debuff', dispellable: true };
const spellWard: StatusDef = {
  id: 'test.spellWard', kind: 'test.spellWard', name: '测试减伤',
  resultModifiers: [{ phase: 'strike', holder: 'target', factor: 0.5, when: { requireKind: 'spell' } }],
};
const enemy = (id: string, slot: number, mp = 1000): LineupUnit => ({
  id, name: id, side: 1, slot, kind: 'npc', attrs: { hp: 10000, maxHp: 10000, speed: 0, physicalAtk: 0, physicalDef: 0, maxMp: 1000, mp, magicDef: 100 },
});

function setup(level: number, enemies = [enemy('target', 0)], attack = 600, fluctuationSeed?: number) {
  const skills = JIUJIE_V6_DEFINITION.skills.map(entry => entry.definition);
  const modifiers = fluctuationSeed === undefined ? { fluctuationMin: 1, fluctuationMax: 1 } : {};
  return createBattle({
    seed: fluctuationSeed ?? 2026,
    versions: COMBAT_V6_CHARACTER_BUILD_VERSIONS,
    ruleset: {
      ...daoyouRulesetV6,
      formulas: { ...daoyouRulesetV6.formulas, ...modifiers },
      decideCommand: () => ({ type: 'defend' }),
    },
    skills,
    statusDefs: [poison, spellWard, ...JIUJIE_V6_DEFINITION.statuses],
    units: [{ id: 'source', name: '九劫修士', side: 0, slot: 0, kind: 'player', level,
      attrs: { hp: 10000, maxHp: 10000, physicalAtk: 0, physicalDef: 0, maxMp: 1000, mp: 1000, magicAtk: attack, speed: 200 },
      skills: skills.map(skill => skill.id), skillLevels: Object.fromEntries(skills.map(skill => [skill.id, level])),
      resources: [{ id: DAO_RAGE_RESOURCE_ID, name: '战意', current: 130, max: 150 }],
    }, ...enemies],
  });
}

function round(battle: ReturnType<typeof setup>, command: Command) {
  const start = battle.log().length;
  battle.submit('source', command);
  battle.lockAndResolve();
  return battle.log().slice(start);
}

describe('九劫雷法', () => {
  it.each([
    [Skill.ThunderPrison, 1, 40], [Skill.ThunderPrison, 3, 120], [Skill.ThunderPrison, 9, 280],
    [Skill.SkyRumble, 1, 80], [Skill.SkyRumble, 3, 120], [Skill.SkyRumble, 9, 240],
  ] as const)('%s 面对 %i 名敌人时预检和实扣 %i 法力', (id, count, cost) => {
    for (const mp of [cost - 1, cost]) {
      const battle = setup(180, Array.from({ length: count }, (_, i) => enemy(`t${i}`, i)));
      const actor = battle.unit('source');
      actor.attrs.mp = mp;
      const quote = battle.queryCommands('source').skills.find(skill => skill.skillId === id)!;
      expect(quote.costs.mp).toBe(cost);
      expect(quote.executionReasons.includes('insufficient-mp')).toBe(mp < cost);
      round(battle, id === Skill.ThunderPrison ? cast(id, 't0') : cast(id));
      expect(actor.attrs.mp).toBe(mp < cost ? mp : 0);
    }
  });

  it.each([{ level: 49, count: 5 }, { level: 50, count: 6 }, { level: 69, count: 6 },
    { level: 70, count: 7 }, { level: 89, count: 7 }, { level: 90, count: 7 }])(
    '万钧雷狱 $level 级的目标档位与首目标劫痕', ({ level, count }) => {
      const battle = setup(level, Array.from({ length: 9 }, (_, index) => enemy(`target${index}`, index)));
      const events = round(battle, cast(Skill.ThunderPrison, 'target8'));
      const hits = events.filter(event => event.type === 'damage' && event.sourceId === 'source');
      expect(hits).toHaveLength(count);
      expect(hits[0]).toMatchObject({ targetId: 'target8' });
      expect(events.filter(event => event.type === 'statusApplied' && event.statusId === Status.TribulationMark))
        .toEqual(level === 90 ? [expect.objectContaining({ unitId: 'target8' })] : []);
    });

  it.each([[1, 897], [2, 804], [5, 525], [7, 525]])('万钧雷狱按实际 %i 靶分灵，固定结果不分灵', (count, amount) => {
    const battle = setup(100, Array.from({ length: count }, (_, index) => enemy('t' + index, index)));
    const events = round(battle, cast(Skill.ThunderPrison, 't0'));
    // (600 × 1.5 − 100 + 130) × 分灵 + 60
    expect(events.flatMap(event => event.type === 'damage' ? [event.amount] : [])).toEqual(Array(count).fill(amount));
  });

  it('五雷天罚高防保底后加心法附伤，暴击只放大可变部分', () => {
    const battle = setup(100);
    battle.unit('target').attrs.magicDef = 2000;
    battle.unit('source').attrs.spellCritRate = 1;
    const events = round(battle, cast(Skill.FivefoldJudgment, 'target'));
    expect(events.find(event => event.type === 'damage'))
      .toMatchObject({ amount: (90 + 300) * daoyouRulesetV6.formulas.critMultiplier + 150 });
  });

  it('五雷天罚和引雷入体的固定结果叠加在法术减伤之后', () => {
    const battle = setup(100);
    battle.applyStatus('target', spellWard.id, 3, 'target');
    round(battle, cast(Skill.DrawLightning, 'source'));
    const events = round(battle, cast(Skill.FivefoldJudgment, 'target'));
    expect(events.find(event => event.type === 'damage' && event.sourceId === 'source')).toMatchObject({ amount: 750 });
  });

  it('五雷天罚首次施加两层劫痕，累积降疗按每层十个百分点计算', () => {
    const battle = setup(100);
    const events = round(battle, cast(Skill.FivefoldJudgment, 'target'));
    expect(events.find(event => event.type === 'damage' && event.sourceId === 'source')).toMatchObject({ amount: 1250 });
    expect(events.filter(event => event.type === 'statusApplied' && event.statusId === Status.TribulationMark))
      .toEqual([expect.objectContaining({ stacks: 2 })]);
    const mark = () => statusesOf(battle.unit('target')).find(status => status.id === Status.TribulationMark);
    expect(mark()?.stacks).toBe(2);
    expect(healTakenFactor(battle.unit('target'))).toBeCloseTo(0.8);
    round(battle, cast(Skill.FivefoldJudgment, 'target'));
    expect(mark()?.stacks).toBe(3);
    expect(healTakenFactor(battle.unit('target'))).toBeCloseTo(0.7);
  });

  it('宁心诀在成功净化后给下一次法术一次免费连击', () => {
    const battle = setup(100);
    round(battle, cast(Skill.ClarityRite, 'source'));
    expect(statusesOf(battle.unit('source')).some(status => status.id === Status.Clarity)).toBe(false);
    battle.applyStatus('source', poison.id, 3, 'target');
    round(battle, cast(Skill.ClarityRite, 'source'));
    expect(statusesOf(battle.unit('source')).some(status => status.id === Status.Clarity)).toBe(true);
    const events = round(battle, cast(Skill.FivefoldJudgment, 'target'));
    expect(events.flatMap(event => event.type === 'damage' && event.sourceId === 'source' ? [event.amount] : []))
      .toEqual([1250, 700]);
    expect(events.filter(event => event.type === 'mpCost' && event.unitId === 'source')).toHaveLength(1);
    expect(statusesOf(battle.unit('source')).some(status => status.id === Status.Clarity)).toBe(false);
  });

  it('青霆的偶数伤害引出紫霆，第二次偶数止住连击且只休息一次', () => {
    const battle = setup(100);
    const events = round(battle, cast(Skill.TwinThunder, 'target'));
    expect(events.flatMap(event => event.type === 'damage' ? [event.amount] : [])).toEqual([1400, 1400]);
    expect(events.flatMap(event => event.type === 'mechanicTriggered' && event.mechanicId.startsWith(Skill.TwinThunder)
      ? [event.name] : [])).toEqual(['青霆', '紫霆']);
    expect(round(battle, cast(Skill.TwinThunder, 'target'))).toContainEqual(expect.objectContaining({
      type: 'actionFailed', unitId: 'source', reason: 'rest',
    }));
  });

  it('阴阳双霆法连从青霆重开，两轮各自最多六段且只收费和休息一次', () => {
    const target = enemy('target', 0);
    target.attrs.hp = target.attrs.maxHp = 50000;
    target.attrs.magicDef = 1080 - 860 / 1.3; // 固定倍率后可变伤害为 860，重现种子 1 的两轮六段奇偶序列。
    const battle = setup(90, [target], 600, 1);
    battle.applyStatus('source', Status.Clarity, 3, 'source');
    const events = round(battle, cast(Skill.TwinThunder, 'target'));
    expect(events.flatMap(event => event.type === 'mechanicTriggered' ? [event.name] : [])).toEqual([
      '青霆', '紫霆', '青霆', '紫霆', '青霆', '紫霆',
      '法术连击',
      '青霆', '紫霆', '青霆', '紫霆', '青霆', '紫霆',
    ]);
    expect(events.filter(event => event.type === 'mpCost' && event.unitId === 'source')).toHaveLength(1);
    expect(round(battle, cast(Skill.TwinThunder, 'target')))
      .toContainEqual(expect.objectContaining({ type: 'actionFailed', unitId: 'source', reason: 'rest' }));
    expect(round(battle, cast(Skill.TwinThunder, 'target')))
      .not.toContainEqual(expect.objectContaining({ type: 'actionFailed', unitId: 'source', reason: 'rest' }));
  });

  it('震霄雷音按实际气血损失扣蓝，法术盾可完全阻止扣蓝', () => {
    const battle = setup(100, [enemy('shielded', 0), enemy('exposed', 1)]);
    battle.unit('exposed').attrs.magicDef = 2000;
    placeBarrierInstance(battle.unit('shielded'), {
      id: 'test.barrier', kind: 'test.barrier', name: '法术护盾', current: 1000,
      remainingRounds: 3, sourceId: 'shielded', appliedRound: 1, damageKinds: ['spell'],
    });
    const events = round(battle, cast(Skill.SkyRumble, 'shielded'));
    expect(battle.unit('exposed').attrs.hp).toBe(10000 - 240);
    expect(events.filter(event => event.type === 'mpDamage').map(event => [event.targetId, event.amount]))
      .toEqual([['exposed', 24]]);
    expect(battle.unit('shielded').attrs.mp).toBe(1000);
  });

  it.each([[50, 730, 1460], [70, 766, 1761], [90, 802, 2005]])('渡劫天雷 %i 级按各目标缺蓝增幅', (level, full, empty) => {
    const battle = setup(level, [enemy('full', 0), enemy('empty', 1, 0)]);
    const events = round(battle, cast(Skill.HeavenlyTribulation, 'full'));
    expect(events.flatMap(event => event.type === 'damage' && event.sourceId === 'source' ? [[event.targetId, event.amount]] : []))
      .toEqual([['full', full], ['empty', empty]]);
  });

  it.each([121, 150, 180])('九劫七招和五项心法面板随实际修习等级成长到 %i', level => {
    const levels = Object.fromEntries(JIUJIE_V6_DEFINITION.methods.map(method => [method.id, level]));
    for (const path of JIUJIE_V6_DEFINITION.paths) {
      const compiled = compileSectDefinitionV6({
        definition: JIUJIE_V6_DEFINITION, characterLevel: 180,
        progress: createEmptySectCombatProgressV6(JIUJIE_V6_DEFINITION.id, path.id, levels),
      });
      if (!compiled.ok) throw new Error(JSON.stringify(compiled.diagnostics));
      const { skillLevels, panel } = compiled.projection;
      for (const skill of [Skill.ThunderPrison, Skill.FivefoldJudgment, Skill.SkyRumble, Skill.ClarityRite,
        Skill.DrawLightning, Skill.TwinThunder, Skill.HeavenlyTribulation]) {
        expect(skillLevels[skill]).toBe(level);
      }
      expect(panel.map(entry => entry.value)).toEqual([
        2 * level, Math.floor(level * 0.3), Math.floor(level * 0.6), Math.floor(level * 0.5), 2 * level,
      ]);
    }
  });

  it('六卷最低等级决定渡劫天雷解锁和等级，保留原五项永久面板来源', () => {
    const levels = Object.fromEntries(JIUJIE_V6_DEFINITION.methods.map(method => [method.id, 120]));
    const compile = () => compileSectDefinitionV6({ definition: JIUJIE_V6_DEFINITION,
      progress: createEmptySectCombatProgressV6(JIUJIE_V6_DEFINITION.id, JIUJIE_PATH_ID.Law, levels), characterLevel: 120 });
    levels[JIUJIE_METHOD_ID.Cloud] = 49;
    const locked = compile();
    expect(locked.ok && locked.projection.activeSkillIds).not.toContain(Skill.HeavenlyTribulation);
    levels[JIUJIE_METHOD_ID.Cloud] = 70;
    const unlocked = compile();
    expect(unlocked.ok && unlocked.projection.skillLevels[Skill.HeavenlyTribulation]).toBe(70);
    expect(unlocked.ok && unlocked.projection.panel).toEqual([
      { attr: 'magicAtk', mode: 'add', value: 240 }, { attr: 'sealResist', mode: 'add', value: 36 },
      { attr: 'magicDef', mode: 'add', value: 72 }, { attr: 'speed', mode: 'add', value: 60 },
      { attr: 'maxHp', mode: 'add', value: 140 },
    ]);
  });
});
