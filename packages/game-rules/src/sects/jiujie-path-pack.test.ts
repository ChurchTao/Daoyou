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
    missing.paths[0].foundationPassives.push('jiujie.passive.missing');
    expect(() => loadJiujiePaths(missing)).toThrow('引用不存在');
  });
});
