import { describe, expect, it } from 'vitest';
import raw from './data/wuxiang-combat.json' with { type: 'json' };
import { loadWuxiangCombatPack } from './wuxiang-pack.js';

describe('无相禅宗佛魔技能包', () => {
  it('心念被动通过共用响应语法接受普通恢复效果', () => {
    const hook = { on: 'onRoundEnd', aim: 'self', effects: [{ type: 'restoreMp', power: 10 }] };
    const pack = loadWuxiangCombatPack({
      ...raw,
      skills: raw.skills.map(skill => skill.id !== 'wuxiang.skill.mind' ? skill : {
        ...skill,
        hooks: [...(skill.hooks ?? []), hook],
      }),
    });
    expect(pack.skills.find(skill => skill.id === 'wuxiang.skill.mind')?.hooks?.at(-1)).toEqual(hook);
  });

  it('拒绝不存在的技能引用、无效表达式和超限初始资源', () => {
    const condition = structuredClone(raw);
    condition.baseSkillIds[0] = 'wuxiang.skill.missing';
    expect(() => loadWuxiangCombatPack(condition)).toThrow('引用不存在');
    const formula = structuredClone(raw);
    formula.skills.find(skill => skill.id === 'wuxiang.skill.pierce')!.effects[0].power = 'floor(';
    expect(() => loadWuxiangCombatPack(formula)).toThrow('power');
    formula.skills.find(skill => skill.id === 'wuxiang.skill.pierce')!.effects[0].power = 'resolvedHits';
    expect(() => loadWuxiangCombatPack(formula)).toThrow('有效打击段数只能在该段结算后读取');
    const sample = structuredClone(raw);
    const allocation = sample.skills.find(skill => skill.id === 'wuxiang.skill.overload')!.effects[0];
    if (allocation.type !== 'sampleCount' || !allocation.snapshots) throw new Error('绝技抽样配置缺失');
    allocation.snapshots.ignoreDefense = 'sampleValue.ignoreDefense';
    expect(() => loadWuxiangCombatPack(sample)).toThrow('未知抽样快照引用');
    const resource = structuredClone(raw);
    resource.resources[0].current = 4;
    expect(() => loadWuxiangCombatPack(resource)).toThrow('初始值超过上限');
  });
});
