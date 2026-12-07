import { describe, expect, it } from 'vitest';
import { COMBAT_V6_SECT_DEFINITIONS } from '@daoyou/game-content/sects';
import { canSelectMeridianNode, connectedMeridianSelection } from './meridian-selection.js';
import { createEmptySectCombatProgressV6 } from './build-state.js';
import { compileSectDefinitionV6 } from './compiler.js';

describe('全宗门统一末层结构', () => {
  it('共用编译器拒绝违反层级和位置规则的自动奖励', () => {
    for (const [layer, slot] of [
      [1, 1],
      [7, 1],
      [7, 2],
      [7, 3],
    ] as const) {
      const invalid = structuredClone(COMBAT_V6_SECT_DEFINITIONS.tianyan);
      const path = invalid.paths[0];
      const node = path.nodes.find(
        (n) => n.layer === layer && n.slot === slot,
      )!;
      node.automatic = !node.automatic;
      const progress = createEmptySectCombatProgressV6(
        invalid.id,
        path.id,
        Object.fromEntries(invalid.methods.map((m) => [m.id, 180])),
      );
      const result = compileSectDefinitionV6({
        definition: invalid,
        progress,
        characterLevel: 180,
      });
      expect(result.ok).toBe(false);
      if (!result.ok)
        expect(result.diagnostics).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              code: 'INVALID_MERIDIAN_LOADOUT',
              message: expect.stringContaining('所有流派统一'),
            }),
          ]),
        );
    }
  });
});

describe('红尘经脉连通选择', () => {
  it('幽都也要求沿相邻列逐层连通', () => {
    const path = COMBAT_V6_SECT_DEFINITIONS.youdu.paths[0];
    const node = path.nodes.find(n => n.layer === 3)!;
    expect(canSelectMeridianNode(path, [], node)).toBe(false);
    expect(connectedMeridianSelection(path, [node.id])).toEqual([]);
  });
});
