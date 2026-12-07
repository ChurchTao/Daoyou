import { describe, expect, it } from 'vitest';
import {
  SECTS_WUXIANG_PATHS_DATA as raw,
  loadWuxiangPathsPack,
} from '@daoyou/game-content/authoring/sects';

describe('无相两条完整经脉', () => {
  it('拒绝重复槽位、悬空被动与非法公式', () => {
    const duplicate = structuredClone(raw);
    duplicate.paths[0].nodes[1].slot = 1;
    expect(() => loadWuxiangPathsPack(duplicate)).toThrow('层级槽位重复');
    const missing = structuredClone(raw);
    missing.paths[0].nodes[0].passives = ['wuxiang.passive.missing'];
    expect(() => loadWuxiangPathsPack(missing)).toThrow('引用不存在');
    const formula = structuredClone(raw);
    formula.passives.find(
      (p) => p.modifiers?.length,
    )!.modifiers![0].damageBonus = 'missingVariable';
    expect(() => loadWuxiangPathsPack(formula)).toThrow('未知表达式标识');
  });
});
