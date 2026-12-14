import { describe, expect, it } from 'vitest';
import {
  SECTS_WUXIANG_PATHS_DATA as raw,
  loadWuxiangPathsPack,
} from '@daoyou/game-content/authoring/sects';

describe('无相两条完整经脉', () => {
  it('拒绝重复槽位、悬空被动与额外的终层选点', () => {
    const duplicate = structuredClone(raw);
    duplicate.paths[0].nodes[1].slot = 1;
    expect(() => loadWuxiangPathsPack(duplicate)).toThrow('层级槽位重复');
    const missing = structuredClone(raw);
    missing.paths[0].nodes[0].passives = ['wuxiang.passive.missing'];
    expect(() => loadWuxiangPathsPack(missing)).toThrow('引用不存在');
    const terminal = structuredClone(raw);
    terminal.paths[0].nodes.find(node => node.layer === 7 && node.slot === 2)!.automatic = true;
    expect(() => loadWuxiangPathsPack(terminal)).toThrow('末端奖励位置不正确');
  });
});
