import { describe, expect, it } from 'vitest';
import { evalExpr } from '@daoyou/combat-core/expr';
import { createUnit } from '@daoyou/combat-core/units';
import { XIAOYUE_COMBAT } from './xiaoyue-pack.js';

describe('啸岳岭内容契约', () => {
  it('狮搏无兽形时计入化形费用，已有兽形只支付攻击费用', () => {
    const source = createUnit({ name: '百兽弟子', side: 0, kind: 'player', attrs: { hp: 100, speed: 10, physicalAtk: 100, physicalDef: 10 }, skills: ['xiaoyue.skill.transform'], skillLevels: { 'xiaoyue.skill.transform': 75 } }, 0);
    const costMp = XIAOYUE_COMBAT.skill('xiaoyue.skill.lion_strike').definition.costMp;
    expect(evalExpr(costMp, { source, skillLevel: 75, targets: 1 })).toBe(140);
    source.statuses.push({ id: 'xiaoyue.status.transform', kind: 'xiaoyue.status.transform', sourceId: source.id,
      remainingRounds: 4, appliedRound: 1, speedMod: 0, attrMods: {}, damageTakenPhysical: 1, damageTakenSpell: 1, healTaken: 1, healDealt: 1, stacks: 1 });
    expect(evalExpr(costMp, { source, skillLevel: 75, targets: 1 })).toBe(80);
  });
});
