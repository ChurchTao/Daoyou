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
    reference.statuses.find(status => status.id === 'wanqiao.status.freeze_pending')!.onExpire!.statusId = 'wanqiao.status.missing';
    expect(() => loadWanqiaoCombatPack(reference)).toThrow('引用不存在');
    const formula = structuredClone(combat);
    formula.skills[0].costMp = 'unverifiedCoefficient*targets';
    expect(() => loadWanqiaoCombatPack(formula)).toThrow('未知表达式');
    const known = structuredClone(combat);
    known.skills[0].costMp = '30+known.wanqiao.passive.missing';
    expect(() => loadWanqiaoCombatPack(known)).toThrow('引用不存在');
    const tickFormula = structuredClone(combat);
    tickFormula.statuses.find(status => status.id === 'wanqiao.status.echo')!.onTick!.hpPower = 'unverifiedCoefficient*skillLevel';
    expect(() => loadWanqiaoCombatPack(tickFormula)).toThrow('未知表达式');
  });

  it('拒绝非法数值边界及越权覆盖技能心法归属', () => {
    const resource = structuredClone(combat);
    resource.resources[0].current = resource.resources[0].max + 1;
    expect(() => loadWanqiaoCombatPack(resource)).toThrow('初始资源超过上限');
    const probability = structuredClone(combat);
    const branch = probability.skills[0].effects.find(effect => effect.type === 'randomBranch')!;
    branch.chance = 2;
    expect(() => loadWanqiaoCombatPack(probability)).toThrow('chance');
    const cost = structuredClone(combat);
    cost.skills[0].costMp = -30;
    expect(() => loadWanqiaoCombatPack(cost)).toThrow('costMp');
    expect(() => loadWanqiaoCombatPack({ ...combat, skills: [{ ...combat.skills[0], sourceMethodId: 'bailu.method.canon' }, ...combat.skills.slice(1)] })).toThrow('sourceMethodId');
  });
});
