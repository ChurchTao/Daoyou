import { describe, expect, it } from 'vitest';
import { LINGXIAO_V6_DEFINITION } from '@daoyou/game-content/sects/lingxiao';
import { createEmptySectCombatProgressV6 } from './build-state.js';
import { compileSectDefinitionV6 } from './compiler.js';

describe('红尘心法进度', () => {
  it('心法升级增加永久面板，并为自己所属的主动技能提供等级', () => {
    const definition = LINGXIAO_V6_DEFINITION;
    const levels = [120, 91, 61, 43, 79, 45];
    const progress = createEmptySectCombatProgressV6(definition.id, definition.paths[0].id,
      Object.fromEntries(definition.methods.map((method, index) => [method.id, levels[index]])));
    const result = compileSectDefinitionV6({ definition, progress, characterLevel: 180 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(Object.fromEntries(Object.entries(result.projection.skillLevels).map(([id, level]) => [id.split('.').at(-1), level]))).toEqual({
      triple: 120, rage_finisher: 120, sword_aura: 91, waiting: 61, shadow_strike: 43, formation: 79, long_drive: 45,
    });
    expect(Object.fromEntries(result.projection.panel.map(({ attr, value }) => [attr, value]))).toEqual({
      physicalAtk: 300, physicalDef: 91, sealResist: 15, speed: 21, maxHp: 90,
    });
  });
});
