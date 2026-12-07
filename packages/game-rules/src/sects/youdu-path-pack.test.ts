import { describe, expect, it } from 'vitest';
import {
  SECTS_YOUDU_PATHS_DATA as raw,
  loadYouduPathsPack,
} from '@daoyou/game-content/authoring/sects';

describe('幽都原版经脉结构', () => {
  it('拒绝重复槽位、缺失引用、非法表达式', () => {
    const duplicate = structuredClone(raw);
    duplicate.paths[0].nodes[1].slot = 1;
    expect(() => loadYouduPathsPack(duplicate)).toThrow('层级槽位重复');
    const missing = structuredClone(raw);
    missing.paths[0].foundationPassives = ['youdu.passive.missing'];
    expect(() => loadYouduPathsPack(missing)).toThrow('引用不存在');
    const expression = structuredClone(raw);
    expression.passives.find(p => p.name === '索魂')!.modifiers![0].sealChanceAdd = 'floor(';
    expect(() => loadYouduPathsPack(expression)).toThrow('sealChanceAdd');
  });
});
