import { describe, expect, it } from 'vitest';
import raw from './data/jiujie-combat.json' with { type: 'json' };
import { loadJiujieCombat } from './jiujie-pack.js';

describe('九劫重做内容契约', () => {
  it.each(['dragon', 'spell', 'physical'])('普通打击由 kind 决定公式，拒绝技能级 %s 覆盖', formula => {
    const pack = structuredClone(raw);
    Object.assign(pack.skills[0], { formula });
    expect(() => loadJiujieCombat(pack)).toThrow(/formula/);
  });

  it('拒绝重复技能、缺失引用与未知表达式', () => {
    const duplicate = structuredClone(raw);
    duplicate.skills[1].id = duplicate.skills[0].id;
    expect(() => loadJiujieCombat(duplicate)).toThrow('重复 ID');
    const missing = structuredClone(raw);
    missing.skills.find(skill => skill.id === 'jiujie.skill.thunder_prison')!.innate!.spellRepeat.guaranteeStatusId = 'jiujie.status.missing';
    expect(() => loadJiujieCombat(missing)).toThrow('引用不存在');
    const formula = structuredClone(raw);
    formula.skills[0].costMp = 'unverifiedCoefficient * 2';
    expect(() => loadJiujieCombat(formula)).toThrow('未知表达式');
  });

  it('校验跨宗状态、资源和效果所在的结算阶段', () => {
    const withEffects = (effects: unknown[]) => {
      const pack = structuredClone(raw);
      Reflect.set(pack.skills[0], 'effects', effects);
      return pack;
    };
    expect(() => loadJiujieCombat(withEffects([{ type: 'applyStatus', statusId: 'bailu.status.focus', duration: 2 }]))).not.toThrow();
    expect(() => loadJiujieCombat(withEffects([{ type: 'applyStatus', statusId: 'tianyan.status.missing', duration: 2 }]))).toThrow('状态引用不存在');
    expect(() => loadJiujieCombat(withEffects([{ type: 'modifyResource', resourceId: 'jiujie.resource.missing', amount: 1 }]))).toThrow('资源引用不存在');
    const notice = { type: 'emitMechanic', mechanicId: 'test.strike', name: '命中',
      when: { expression: 'strikeOverkill == 0' } };
    expect(() => loadJiujieCombat(withEffects([notice]))).toThrow('当前阶段无法读取 strikeOverkill');
    expect(() => loadJiujieCombat(withEffects([{ ...notice, when: { expression: 'statusDuration > 0' } }]))).toThrow('当前阶段无法读取 statusDuration');
    expect(() => loadJiujieCombat(withEffects([{ ...notice, when: { expression: 'hpDamage > 0' } }]))).toThrow('当前阶段无法读取 hpDamage');
    expect(() => loadJiujieCombat(withEffects([{ ...notice, when: { expression: 'actionFact.missing' } }]))).toThrow('未声明的战斗事实');
    expect(() => loadJiujieCombat(withEffects([{ type: 'strike', kind: 'physical', power: 300, afterStrike: [notice] }]))).not.toThrow();
  });
});
