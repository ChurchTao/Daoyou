import { describe, expect, it } from 'vitest';
import combat from './data/wanqiao-combat.json' with { type: 'json' };
import { loadWanqiaoCombatPack } from './wanqiao-pack.js';

describe('万窍山内容契约', () => {
  it('拒绝重复ID、缺失技能／状态引用与未知公式', () => {
    const duplicate = structuredClone(combat);
    duplicate.skills[1].id = duplicate.skills[0].id;
    expect(() => loadWanqiaoCombatPack(duplicate)).toThrow('重复 ID');
    const missing = structuredClone(combat);
    missing.baseSkillIds.push('wanqiao.skill.missing');
    expect(() => loadWanqiaoCombatPack(missing)).toThrow('技能引用不存在');
    const reference = structuredClone(combat);
    reference.skills.find(skill => skill.id === 'wanqiao.skill.resonate')!.resourceCosts![0].resourceId = 'wanqiao.resource.missing';
    expect(() => loadWanqiaoCombatPack(reference)).toThrow('引用不存在');
    const formula = structuredClone(combat);
    formula.skills[0].costMp = 'unverifiedCoefficient*targets';
    expect(() => loadWanqiaoCombatPack(formula)).toThrow('未知表达式');
    const known = structuredClone(combat);
    known.skills[0].costMp = '30+known.wanqiao.passive.missing';
    expect(() => loadWanqiaoCombatPack(known)).toThrow('未知表达式引用');
  });

  it('拒绝非法数值边界及越权覆盖技能心法归属', () => {
    const resource = structuredClone(combat);
    resource.resources[0].current = resource.resources[0].max + 1;
    expect(() => loadWanqiaoCombatPack(resource)).toThrow('初始值超过上限');
    expect(() => loadWanqiaoCombatPack({ ...combat, skills: [
      { ...combat.skills[0], effects: [{ type: 'rule', rule: 'wanqiao.unknown' }] },
      ...combat.skills.slice(1),
    ] })).toThrow('skills.0.effects.0');
    const cost = structuredClone(combat);
    cost.skills[0].costMp = -30;
    expect(() => loadWanqiaoCombatPack(cost)).toThrow('costMp');
    expect(() => loadWanqiaoCombatPack({ ...combat, skills: [{ ...combat.skills[0], sourceMethodId: 'bailu.method.canon' }, ...combat.skills.slice(1)] })).toThrow('sourceMethodId');
  });
});
