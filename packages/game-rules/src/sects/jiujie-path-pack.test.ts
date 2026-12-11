import { describe, expect, it } from 'vitest';
import {
  SECTS_JIUJIE_PATHS_DATA as raw,
  loadJiujiePaths,
} from '@daoyou/game-content/authoring/sects';

describe('九劫双流派经脉', () => {
  it('拒绝断层/重复槽位和失效引用', () => {
    const duplicate = structuredClone(raw);
    duplicate.paths[0].nodes[0].slot = 2;
    expect(() => loadJiujiePaths(duplicate)).toThrow('层级槽位重复');
    const missing = structuredClone(raw);
    missing.paths[0].nodes[0].passives = ['jiujie.passive.missing'];
    expect(() => loadJiujiePaths(missing)).toThrow('引用不存在');
  });

  it('第七层只允许中间可选，两边必须随终点自动奖励', () => {
    const misplaced = structuredClone(raw);
    const terminal = misplaced.paths[1].nodes.find(node => node.layer === 7 && node.slot === 2)!;
    terminal.automatic = true;
    expect(() => loadJiujiePaths(misplaced)).toThrow('第七层只有中央可选');
  });
});
