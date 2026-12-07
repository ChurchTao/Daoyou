import { describe, expect, it } from 'vitest';
import { createEmptySectCombatProgressV6 } from './build-state.js';
import { compileSectDefinitionV6 } from './compiler.js';
import {
  SECTS_TIANYAN_PATHS_DATA as raw,
  loadTianyanPaths,
} from '@daoyou/game-content/authoring/sects';
import { TIANYAN_V6_DEFINITION as definition } from '@daoyou/game-content/sects/tianyan';

describe('天衍经脉连线', () => {
  it('跳层和跨两列不能获得节点效果', () => {
    const path = definition.paths[0];
    for (const nodes of [
      [path.nodes[3].id],
      [path.nodes[0].id, path.nodes[5].id],
    ]) {
      const progress = createEmptySectCombatProgressV6(
        'tianyan',
        path.id,
        Object.fromEntries(definition.methods.map((m) => [m.id, 180])),
      );
      progress.meridianDepth = 7;
      progress.meridianLoadouts.find((l) => l.pathId === path.id)!.nodeIds =
        nodes;
      const result = compileSectDefinitionV6({
        definition,
        progress,
        characterLevel: 180,
      });
      expect(
        (result.ok ? result.projection.diagnostics : result.diagnostics).some(
          (d) => d.code === 'MERIDIAN_CONNECTION_INCOMPLETE',
        ),
      ).toBe(true);
      if (result.ok)
        expect(result.projection.passiveSkillIds).not.toContain(
          path.nodes.find((n) => n.id === nodes.at(-1))!.passives![0].definition
            .id,
        );
    }
  });
  it('拒绝重复槽位和不存在的被动', () => {
    const duplicate = structuredClone(raw);
    duplicate.paths[0].nodes[1].slot = 1;
    expect(() => loadTianyanPaths(duplicate)).toThrow('层级槽位重复');
    const missing = structuredClone(raw);
    missing.paths[0].nodes[0].passives[0] = 'tianyan.passive.missing';
    expect(() => loadTianyanPaths(missing)).toThrow('被动引用不存在');
  });
});
