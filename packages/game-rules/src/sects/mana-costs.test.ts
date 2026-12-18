import { describe, expect, it } from 'vitest';
import { evalExpr } from '@daoyou/combat-core/expr';
import { createBattle } from '@daoyou/combat-core/session';
import { createUnit } from '@daoyou/combat-core/units';
import type { SkillDef } from '@daoyou/combat-core/types';
import { COMBAT_V6_SECT_DEFINITIONS } from '@daoyou/game-content/sects';
import { COMBAT_V6_CHARACTER_BUILD_VERSIONS } from '@daoyou/game-domain/combat';
import { daoyouRulesetV6 } from '../combat/daoyou/index.js';

const definitions = Object.values(COMBAT_V6_SECT_DEFINITIONS);
const skills = [...new Map(definitions.flatMap(def => [
  ...def.skills,
  ...def.paths.flatMap(path => [...(path.grantSkills ?? []), ...path.nodes.flatMap(node => node.grantSkills ?? [])]),
]).map(entry => [entry.definition.id, entry.definition])).values()];
const get = (id: string) => skills.find(skill => skill.id === id)!;
const source = createUnit({ id: 's', name: '修士', kind: 'player', side: 0, level: 180, attrs: { hp: 100, maxHp: 1000, mp: 10000 }, skills: ['xiaoyue.skill.transform'], skillLevels: { 'xiaoyue.skill.transform': 180 } }, 0);

describe('宗门法力定价', () => {
  it('各宗主动技能在单目标、相同状态下不随心法等级涨价', () => {
    for (const skill of skills.filter(skill => !skill.tags.includes('passive'))) {
      const costs = [1, 90, 180].map(skillLevel => evalExpr(skill.costMp, {
        source, skillLevel, targets: 1, state: { round: 1, units: [source] },
      }));
      expect(new Set(costs).size, skill.id).toBe(1);
    }
  });

  it.each([
    ['jiujie.skill.fivefold_judgment', 100], ['jiujie.skill.clarity_rite', 100],
    ['jiujie.skill.draw_lightning', 80], ['jiujie.skill.twin_thunder', 120],
    ['wuxiang.skill.strike', 80], ['tianyan.skill.clarity', 60],
  ] as const)('%s 的固定法力费用为 %i', (id, cost) => {
    expect(battle(get(id)).queryCommands('s').skills[0].costs.mp).toBe(cost);
  });

  function battle(skill: SkillDef) {
    return createBattle({ seed: 17, ruleset: daoyouRulesetV6, versions: COMBAT_V6_CHARACTER_BUILD_VERSIONS,
      skills: [skill], statusDefs: definitions.flatMap(def => def.statuses),
      units: [
        { ...source, attrs: { ...source.attrs, speed: 100 }, skills: [skill.id] },
        { id: 'a', name: '友方', kind: 'player', side: 0, attrs: { hp: 100, maxHp: 1000 } },
        { id: 'pet', name: '灵兽', kind: 'pet', side: 0, ownerId: 's', attrs: { hp: 100, maxHp: 1000 } },
        { id: 'enemy', name: '对手', kind: 'player', side: 1, attrs: { hp: 100000 } },
      ] });
  }
  it('斩业火按合法目标预检和实扣，法力差一点时不蓄念', () => {
    for (const mp of [44, 45]) {
      const b = battle(get('wuxiang.skill.pierce'));
      b.unit('s').attrs.mp = mp;
      const option = b.queryCommands('s').skills[0];
      expect(option.costs.mp).toBe(45);
      expect(option.executionReasons.includes('insufficient-mp')).toBe(mp < 45);
      b.submit('s', { type: 'skill', skillId: 'wuxiang.skill.pierce', targets: ['enemy'] });
      for (const id of ['a', 'pet', 'enemy']) b.submit(id, { type: 'defend' });
      b.lockAndResolve();
      expect(b.unit('s').attrs.mp).toBe(mp === 45 ? 0 : 44);
    }
  });
});
