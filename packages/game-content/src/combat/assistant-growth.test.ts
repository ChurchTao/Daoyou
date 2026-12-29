import { ATTR_NAMES } from '@daoyou/combat-core/constants';
import { ASSISTANT_ROLES } from '@daoyou/game-domain/assistants';
import { describe, expect, it } from 'vitest';
import { loadAssistantGrowth } from './assistant-growth.js';
import raw from './data/assistant-growth.json' with { type: 'json' };

describe('助战成长表', () => {
  it('逐档覆盖所有境界，基础值不可被战局改写', () => {
    const data = structuredClone(raw);
    const table = loadAssistantGrowth(data);
    data.profiles.physical.maxHp[0] = 1;
    expect(table.physical[5].maxHp).toBe(raw.profiles.physical.maxHp[0]);
    for (const profile of ASSISTANT_ROLES) {
      expect(Object.keys(table[profile]).map(Number)).toEqual(raw.levels);
      for (const row of Object.values(table[profile])) {
        expect(Object.isFrozen(row)).toBe(true);
        expect(Object.keys(row).sort()).toEqual(
          ATTR_NAMES.filter((k) => k !== 'hp' && k !== 'mp').sort(),
        );
      }
    }
  });

  it('拒绝阶段错位、列长度错误、属性缺漏、覆盖和越界', () => {
    const changes: Array<(data: typeof raw) => void> = [
      (d) => d.levels.reverse(),
      (d) => d.levels.pop(),
      (d) => d.profiles.healer.healPower.pop(),
      (d) => Reflect.deleteProperty(d.profiles, 'control'),
      (d) => Reflect.deleteProperty(d.profiles.physical, 'hit'),
      (d) => Object.assign(d.common, { physicalAtk: 1 }),
      (d) => Object.assign(d.common, { hp: 5 }),
      (d) => Object.assign(d.profiles.support, { extra: d.levels }),
      (d) => (d.common.critRate = 1.01),
      (d) => (d.common.defenseCultivate = -1),
      (d) => (d.profiles.control.speed[1] = 0),
      (d) => (d.profiles.physical.maxHp[0] = 0),
      (d) => (d.profiles.defender.physicalDef[2] = 1.5),
      (d) => (d.profiles.magical.magicAtk[0] = Infinity),
      (d) => (d.profiles.magical.magicAtk[0] = Number.MAX_SAFE_INTEGER + 1),
    ];
    for (const change of changes) {
      const data = structuredClone(raw);
      change(data);
      expect(() => loadAssistantGrowth(data), String(change)).toThrow();
    }
  });
});
