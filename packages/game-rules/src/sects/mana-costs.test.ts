import { describe, expect, it } from 'vitest';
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

describe('八宗门法力定价', () => {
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
  it('本愿印额外治疗计入预检与扣费，法力差一点时不会免费获得额外治疗', () => {
    for (const mp of [299, 300]) {
      const b = battle(get('wuxiang.skill.nectar'));
      b.applyStatus('a', 'wuxiang.status.vow', 5, 's');
      b.unit('s').attrs.mp = mp;
      const option = b.queryCommands('s').skills[0];
      expect(option.costs.mp).toBe(300);
      expect(option.executionReasons.includes('insufficient-mp')).toBe(mp < 300);
      b.submit('s', { type: 'skill', skillId: 'wuxiang.skill.nectar', targets: ['s'] });
      for (const id of ['a', 'pet', 'enemy']) b.submit(id, { type: 'defend' });
      b.lockAndResolve();
      expect(b.unit('s').attrs.mp).toBe(mp === 300 ? 0 : 299);
      expect(b.unit('a').attrs.hp).toBe(mp === 300 ? 520 : 100);
    }
  });
});
