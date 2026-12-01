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

describe('八宗门法力定价', () => {
  it('原有无耗蓝技能保留气血或战意代价，仅暂缓技能保留等级费用', () => {
    const active = skills.filter(skill => !skill.tags.includes('passive'));
    expect(new Set(active.map(skill => skill.school)).size).toBe(8);
    expect(active).toHaveLength(117);
    for (const skill of active) {
      if (['bailu.skill.juqi', 'xiaoyue.skill.mana_breath', 'lingxiao.skill.triple', 'lingxiao.skill.waiting', 'lingxiao.skill.formation', 'wanqiao.skill.blood', 'bailu.skill.jinsheng', 'wuxiang.skill.cleanse'].includes(skill.id)) {
        expect(evalExpr(skill.costMp, { source }), skill.id).toBe(0);
        continue;
      }
      const costs = [1, 90, 180].map(skillLevel => evalExpr(skill.costMp, { source, skillLevel, targets: 1, state: { round: 1, units: [source] } }));
      expect(costs[0], skill.id).toBeGreaterThan(0);
      expect(costs.every(Number.isInteger), skill.id).toBe(true);
      const deferred = ['bailu.skill.shesheng', 'jiujie.skill.charge', 'jiujie.skill.absorb', 'jiujie.skill.tribulation', 'wuxiang.skill.burn', 'wuxiang.skill.unbind', 'wuxiang.skill.turn', 'wanqiao.skill.hollow'];
      if (deferred.includes(skill.id)) {
        expect(costs[2], skill.id).toBeGreaterThan(costs[0]);
      } else {
        expect(new Set(costs).size, skill.id).toBe(1);
      }
    }
  });

  it.each([
    ['youdu.skill.wither', 60], ['wuxiang.skill.nectar', 150],
    ['wuxiang.skill.restore', 150], ['wanqiao.skill.rest', 150],
    ['bailu.skill.fuyuan', 150], ['jiujie.skill.thunder_slash', 40],
    ['lingxiao.skill.sword_aura', 60], ['tianyan.skill.fire', 40],
    ['xiaoyue.skill.chain_strike', 80],
  ])('%s 的180级单目标基础费用为 %i', (id, cost) => {
    expect(evalExpr(get(id as string).costMp, { source, skillLevel: 180, targets: 1, state: { round: 1, units: [source] } })).toBe(cost);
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
  it('销魂蚀骨固定收费，队友倒地不改变施放费，预检和实际扣款一致', () => {
    for (const downed of [false, true]) {
      const b = battle(get('youdu.skill.wither'));
      b.unit('a').flags.downed = downed;
      const cost = 60;
      expect(b.queryCommands('s').skills[0].costs.mp).toBe(cost);
      b.submit('s', { type: 'skill', skillId: 'youdu.skill.wither', targets: ['enemy'] });
      for (const id of ['a', 'pet', 'enemy']) b.submit(id, { type: 'defend' });
      b.lockAndResolve();
      expect(b.unit('s').attrs.mp).toBe(10000 - cost);
      expect(b.unit('pet').attrs.hp).toBe(100);
    }
  });
  it('本愿印额外治疗计入预检与扣费，法力差一点时不会免费获得额外治疗', () => {
    for (const mp of [299, 300]) {
      const b = battle(get('wuxiang.skill.nectar'));
      b.applyStatus('a', 'wuxiang.status.vow', 5, 's');
      b.unit('s').attrs.mp = mp;
      const option = b.queryCommands('s').skills[0];
      expect(option.costs.mp).toBe(300);
      expect(option.reasons.includes('insufficient-mp')).toBe(mp < 300);
      b.submit('s', { type: 'skill', skillId: 'wuxiang.skill.nectar', targets: ['s'] });
      for (const id of ['a', 'pet', 'enemy']) b.submit(id, { type: 'defend' });
      b.lockAndResolve();
      expect(b.unit('s').attrs.mp).toBe(mp === 300 ? 0 : 299);
      expect(b.unit('a').attrs.hp).toBe(mp === 300 ? 520 : 100);
    }
  });
});
