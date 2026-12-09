import { describe, expect, it } from 'vitest';
import { createBattle, effectiveAttrs, restoreBattle } from '@daoyou/combat-core';
import type { Command, LineupUnit, SkillDef } from '@daoyou/combat-core/types';
import { COMBAT_V6_CHARACTER_BUILD_VERSIONS as versions } from '@daoyou/game-domain/combat';
import { YOUDU_SKILL_ID as Skill, YOUDU_STATUS_ID as Status, YOUDU_V6_DEFINITION as definition } from '@daoyou/game-content/sects/youdu';
import { daoyouRulesetV6 } from '../combat/daoyou/index.js';

const base = definition.skills.map(({ definition }) => definition);
const counter: SkillDef = { id: 'test.counter', name: '反击', tags: ['spell'],
  targeting: { side: 'enemy' }, effects: [{ type: 'fixedHit', power: 20_000 }] };
const support: SkillDef = { id: 'test.art', name: '器诀', tags: ['art'],
  targeting: { side: 'self' }, costMp: 30, effects: [{ type: 'restoreMp', power: 1 }] };
const skills = [...base, counter, support];
const waiting = { type: 'defend' } as const;
const cast = (skillId: string, target: string): Command => ({ type: 'skill', skillId, targets: [target] });
type Battle = ReturnType<typeof createBattle>;
function fixture(level = 60, extras: LineupUnit[] = []) {
  const input = {
    versions, seed: 19, ruleset: daoyouRulesetV6, skills, statusDefs: definition.statuses,
    units: [
      { id: 's', name: '幽都', kind: 'player', side: 0, level: 180, tags: ['sect.youdu'], skills: base.map(skill => skill.id),
        skillLevels: Object.fromEntries(base.map(skill => [skill.id, level])),
        attrs: { hp: 10_000, maxHp: 10_000, mp: 1000, maxMp: 1000, speed: 1000, magicAtk: 600, healPower: 200 },
        resources: [{ id: 'combat.resource.rage', name: '战意', current: 130, max: 150 }] },
      { id: 'a', name: '队友', kind: 'player', side: 0, level: 90, skills: [support.id],
        attrs: { hp: 10_000, maxHp: 10_000, mp: 100, maxMp: 100, speed: 500, physicalAtk: 1000, physicalDef: 760 } },
      { id: 'pet', name: '灵兽', kind: 'pet', side: 0, ownerId: 's', attrs: { hp: 10_000, maxHp: 10_000 } },
      { id: 't', name: '敌人', kind: 'player', side: 1, skills: [counter.id, Skill.Insight],
        attrs: { hp: 4000, maxHp: 4000, mp: 1000, maxMp: 1000, speed: 10, physicalDef: 1000 } },
      ...extras,
    ] satisfies LineupUnit[],
  };
  return { battle: createBattle(input), input };
}
function round(battle: Battle, commands: Record<string, Command> = {}) {
  for (const unit of battle.state.units) {
    if (!unit.flags.dead && !unit.flags.downed) battle.submit(unit.id, commands[unit.id] ?? waiting);
  }
  battle.lockAndResolve();
}

describe('幽都手游神通', () => {
  it('裂魂咒按心法解锁目标个数，只向首目标施加摄魂，少目标依实付费', () => {
    const others: LineupUnit[] = Array.from({ length: 5 }, (_, i) => ({
      id: 'e' + i, name: '敌援', side: 1, kind: 'npc', attrs: { hp: 40_000, maxHp: 40_000 },
    }));
    for (const [level, count] of [[59, 3], [60, 4], [69, 4], [70, 5], [89, 5], [90, 6]]) {
      const { battle } = fixture(level, others);
      round(battle, { s: cast(Skill.Edict, 't') });
      expect(battle.unit('s').attrs.mp).toBe(1000 - 35 * count);
      expect(battle.unit('t').statuses.find(status => status.id === Status.Siphon)?.remainingRounds).toBe(3);
      expect(battle.unit('e0').statuses.some(status => status.id === Status.Siphon)).toBe(false);
    }
    const { battle } = fixture(90);
    round(battle, { s: cast(Skill.Edict, 't') });
    expect(battle.unit('s').attrs.mp).toBe(965);
  });

  it('群疗使用敌方当前气血快照，灵兽无治疗，魂毒精确扣五次，恢复快照不重置期限', () => {
    const { battle, input } = fixture();
    for (const id of ['s', 'a', 'pet']) battle.unit(id).attrs.hp = 5000;
    round(battle, { s: cast(Skill.Wither, 't') });
    expect(battle.unit('s').attrs.mp).toBe(920);
    expect(battle.unit('s').attrs.hp).toBe(5429);
    expect(battle.unit('a').attrs.hp).toBe(5429);
    expect(battle.unit('pet').attrs.hp).toBe(5000);
    expect(battle.unit('t').attrs.hp).toBe(4000 - 542 - 180);
    const restored = restoreBattle(input, battle.snapshot(), battle.log());
    for (let i = 0; i < 5; i++) round(restored);
    expect(restored.unit('t').attrs.mp).toBe(850);
    expect(restored.unit('t').attrs.hp).toBe(4000 - 542 - 5 * 180);
    expect(restored.unit('t').statuses).toHaveLength(0);
  });

  it('幽影遁可给队友，器诀结算前显形，四回合间隔照常持续', () => {
    const { battle } = fixture(90);
    round(battle, { s: cast(Skill.Stealth, 'a') });
    expect(effectiveAttrs(battle.unit('a')).physicalDef).toBe(684);
    expect(effectiveAttrs(battle.unit('a')).physicalAtk).toBe(1072);
    expect(battle.queryCommands('t').attackTargetIds).not.toContain('a');
    round(battle, { a: cast(support.id, 'a') });
    expect(battle.queryCommands('t').attackTargetIds).toContain('a');
    expect(battle.queryCommands('s').skills.find(skill => skill.skillId === Skill.Stealth)?.selectableTargetIds).not.toContain('a');
    round(battle);
    round(battle);
    expect(battle.queryCommands('s').skills.find(skill => skill.skillId === Skill.Stealth)?.selectableTargetIds).toContain('a');
  });

  it('拘灵术先附禁锢再伤害，二级中毒延时，休息时不能攻击', () => {
    const { battle } = fixture(90);
    round(battle, { s: cast(Skill.Wither, 't') });
    battle.unit('t').attrs.hp = 20;
    round(battle, { s: cast(Skill.SoulSeal, 't') });
    expect(battle.unit('s').resources[0].current).toBe(0);
    expect(battle.unit('s').flags.skipNextAction).toBe(true);
    expect(battle.unit('t').flags.downed).toBe(true);
    const log = battle.log();
    expect(log.findIndex(event => event.type === 'statusApplied' && event.statusId === Status.SoulSeal && event.duration === 6))
      .toBeLessThan(log.findIndex(event => event.type === 'unitDowned' && event.unitId === 't'));
  });
});
