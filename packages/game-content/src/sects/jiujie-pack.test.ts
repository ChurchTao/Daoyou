import { describe, expect, it } from 'vitest';
import raw from './data/jiujie-combat.json' with { type: 'json' };
import { loadJiujieCombat } from './jiujie-pack.js';

describe('九劫重做内容契约', () => {
  it('拒绝重复技能、缺失引用与未知表达式', () => {
    const duplicate = structuredClone(raw);
    duplicate.skills[1].id = duplicate.skills[0].id;
    expect(() => loadJiujieCombat(duplicate)).toThrow('重复 ID');
    const missing = structuredClone(raw);
    missing.skills.find(skill => skill.id === 'jiujie.skill.tribulation')!.barrierAlternativeCost = 'jiujie.status.missing';
    expect(() => loadJiujieCombat(missing)).toThrow('引用不存在');
    const formula = structuredClone(raw);
    formula.skills[0].costMp = 'unverifiedCoefficient * 2';
    expect(() => loadJiujieCombat(formula)).toThrow('未知表达式');
  });
});
