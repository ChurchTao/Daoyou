import { describe, expect, it } from 'vitest';
import {
  SECTS_YOUDU_PATHS_DATA as raw,
  loadYouduPathsPack,
} from '@daoyou/game-content/authoring/sects';

describe('幽都手游经脉结构', () => {
  it('拒绝重复槽位、缺失引用、非法表达式', () => {
    const duplicate = structuredClone(raw);
    duplicate.paths[0].nodes[1].slot = 1;
    expect(() => loadYouduPathsPack(duplicate)).toThrow('层级槽位重复');
    const missing = structuredClone(raw);
    missing.paths[0].foundationPassives = ['youdu.passive.missing'];
    expect(() => loadYouduPathsPack(missing)).toThrow('引用不存在');
    const expression = structuredClone(raw);
    const patch = expression.paths[1].nodes.flatMap(node => node.patches ?? [])
      .find(candidate => candidate.operation === 'setCostMp')!;
    patch.value = 'floor(';
    expect(() => loadYouduPathsPack(expression)).toThrow('value');
    const terminal = structuredClone(raw);
    terminal.paths[0].nodes.find(node => node.layer === 7 && node.slot === 2)!.automatic = true;
    expect(() => loadYouduPathsPack(terminal)).toThrow('第七层只有中央可选');
  });
});
