import { describe, expect, it } from 'vitest';
import rawCombat from './data/bailu-combat.json' with { type: 'json' };
import rawPaths from './data/bailu-paths.json' with { type: 'json' };
import { loadBailuCombatPack } from './bailu-pack.js';
import { loadBailuPathsPack } from './bailu-path-pack.js';

describe('白鹿内容契约', () => {
  it('拒绝无需条件即可形成循环的状态响应', () => {
    const paths = structuredClone(rawPaths);
    Reflect.set(paths.passives[0], 'hooks', [{
      on: 'onStatusResolved', aim: 'self', targetIsSelf: true, when: { statusResults: ['applied'] },
      effects: [{ type: 'applyStatus', statusId: 'bailu.status.focus', duration: 2, delivery: 'attached' }],
    }]);
    expect(() => loadBailuPathsPack(paths)).toThrow('状态响应循环');
  });
  it('拒绝未知字段、缺失状态、无效表达式和重复经脉槽位', () => {
    const unknown = structuredClone(rawCombat);
    Reflect.set(unknown.skills[0], 'uncheckedDamage', 9999);
    expect(() => loadBailuCombatPack(unknown)).toThrow('uncheckedDamage');
    for (const [field, value] of [['blocksSpell', true], ['blockedCommands', ['attack']], ['sealScope', 'spellDamage']] as const) {
      const invalid = structuredClone(rawCombat);
      Reflect.set(invalid.statuses[0], field, value);
      expect(() => loadBailuCombatPack(invalid)).toThrow();
    }
    const missing = structuredClone(rawCombat);
    missing.baseSkillIds.push('bailu.skill.missing');
    expect(() => loadBailuCombatPack(missing)).toThrow('技能引用不存在');
    const expression = structuredClone(rawCombat);
    expression.skills[0].costMp = 'unreviewedDamage * 10';
    expect(() => loadBailuCombatPack(expression)).toThrow('未知表达式');
    const foreign = structuredClone(rawCombat);
    Reflect.set(foreign.skills[2], 'effects', [{ type: 'applyStatus', statusId: 'youdu.status.missing', duration: 2 }]);
    expect(() => loadBailuCombatPack(foreign)).toThrow('statusId');
    const slots = structuredClone(rawPaths);
    slots.paths[0].nodes[1].slot = slots.paths[0].nodes[0].slot;
    expect(() => loadBailuPathsPack(slots)).toThrow('层级槽位重复');
    const reference = structuredClone(rawPaths);
    reference.paths[0].foundationPassives.push('bailu.passive.missing');
    expect(() => loadBailuPathsPack(reference)).toThrow('引用不存在');
  });
});
