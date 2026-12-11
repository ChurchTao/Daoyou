import { describe, expect, it } from 'vitest';
import {
  SECTS_YOUDU_COMBAT_DATA as raw,
  loadYouduCombatPack,
  compileYouduCombatPack,
} from '@daoyou/game-content/authoring/sects';
import { CommandType } from '@daoyou/combat-core/enums';
import { createBattle } from '@daoyou/combat-core/session';
import { daoyouRulesetV6 } from '../combat/daoyou/index.js';
import { COMBAT_V6_CHARACTER_BUILD_VERSIONS } from '@daoyou/game-domain/combat';

function cast(data: unknown, index = 0) {
  const pack = compileYouduCombatPack(loadYouduCombatPack(data));
  const skill = pack.baseSkills[index].definition;
  const battle = createBattle({
    seed: 7, versions: COMBAT_V6_CHARACTER_BUILD_VERSIONS, ruleset: daoyouRulesetV6,
    skills: [skill], statusDefs: pack.statuses,
    units: [
      { id: 'caster', name: '施法者', side: 0, kind: 'player', skills: [skill.id], skillLevels: { [skill.id]: 10 }, attrs: { hp: 10000, mp: 1000, maxMp: 1000, speed: 100, physicalAtk: 10, physicalDef: 10 } },
      { id: 'target', name: '目标', side: 1, kind: 'npc', attrs: { hp: 10000, speed: 1, physicalAtk: 10, physicalDef: 10 } },
    ],
  });
  battle.submit('caster', { type: CommandType.Skill, skillId: skill.id, targets: ['target'] });
  battle.submit('target', { type: CommandType.Defend });
  battle.lockAndResolve();
  return battle.snapshot();
}
describe('幽都技能与状态样板', () => {
  it('拒绝未知字段、机制、状态引用、表达式变量与语法', () => {
    const cases = [
      { ...raw, script: 'unsafe' },
      { ...raw, baseSkillIds: ['youdu.skill.missing'] },
      { ...raw, skills: [{ ...raw.skills[0], effects: [{ type: 'unknown' }] }] },
      { ...raw, skills: [{ ...raw.skills[0], effects: [{ type: 'applyStatus', statusId: 'youdu.status.missing', duration: 3 }] }] },
      { ...raw, skills: [{ ...raw.skills[0], costMp: 'unknown + 1' }] },
      { ...raw, skills: [{ ...raw.skills[0], costMp: 'floor(' }] },
    ];
    for (const data of cases) expect(() => loadYouduCombatPack(data)).toThrow('content/data/youdu-combat.json:');
  });
  it('配置修改进入真实战斗伤害与耗蓝结算', () => {
    const changed = { ...raw, skills: raw.skills.map((skill, i) => i ? skill : {
      ...skill, costMp: 100, effects: [{ type: 'strike', kind: 'fixed', power: 2000 }],
    }) };
    const before = cast(raw);
    const after = cast(changed);
    expect(after.units.find(u => u.id === 'caster')!.attrs.mp).toBe(900);
    expect(after.units.find(u => u.id === 'target')!.attrs.hp).toBeLessThan(before.units.find(u => u.id === 'target')!.attrs.hp);
  });
});
