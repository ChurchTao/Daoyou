import { describe, expect, it } from 'vitest';
import {
  createEmptySectCombatProgressV6,
  createFreshCombatV6MethodLevels,
} from '../build-state.js';
import { COMBAT_V6_SECT_DEFINITIONS } from '@daoyou/game-content/sects';
import { compileCurrentSectCombatV6 } from '../index.js';
import {
  methodTrainingCost,
  sectV6Change,
  transferSectProgress,
} from '../progression.js';

const reference = {
  membershipId: '00000000-0000-4000-8000-000000000001',
  expectedRevision: 0,
};
const definitions = Object.values(COMBAT_V6_SECT_DEFINITIONS);
function fresh() {
  const d = definitions[0];
  return createEmptySectCombatProgressV6(
    d.id,
    d.paths[0].id,
    createFreshCombatV6MethodLevels(d.id),
  );
}
describe('v6 sect progression', () => {
  it('upgrades exactly once, preserving source and respecting both caps', () => {
    const p = fresh(),
      d = definitions[0];
    const primary = d.methods.find((m) => m.isPrimary)!;
    const branch = d.methods.find((m) => !m.isPrimary)!;
    expect(() =>
      sectV6Change(p, 30, {
        ...reference,
        action: 'train',
        methodId: branch.id,
      }),
    ).toThrow('分支');
    const next = sectV6Change(p, 30, {
      ...reference,
      action: 'train',
      methodId: primary.id,
    }).progress;
    expect(next.methods[primary.id]).toBe(2);
    expect(p.methods[primary.id]).toBe(1);
    expect(
      sectV6Change(next, 30, {
        ...reference,
        action: 'train',
        methodId: branch.id,
      }).progress.methods[branch.id],
    ).toBe(2);
    for (const [level, cap] of [
      [30, 40],
      [180, 180],
    ]) {
      p.methods[primary.id] = cap;
      expect(() =>
        sectV6Change(p, level, {
          ...reference,
          action: 'train',
          methodId: primary.id,
        }),
      ).toThrow('上限');
    }
  });
  it('trains shared methods before selecting a path without assigning one', () => {
    for (const definition of definitions) {
      const p = createEmptySectCombatProgressV6(
        definition.id,
        definition.paths[0].id,
        createFreshCombatV6MethodLevels(definition.id),
      );
      p.activePathId = '';
      const primary = definition.methods.find((method) => method.isPrimary)!;
      const branch = definition.methods.find((method) => !method.isPrimary)!;
      const trained = sectV6Change(p, 10, {
        ...reference,
        action: 'train',
        methodId: primary.id,
        targetLevel: 2,
      });
      expect(trained.progress.activePathId).toBe('');
      expect(trained.progress.methods[primary.id]).toBe(2);
      expect(trained.cost).toEqual(methodTrainingCost(2));
      expect(p.methods[primary.id]).toBe(1);
      expect(trained.progress.meridianLoadouts).toEqual(p.meridianLoadouts);
      expect(
        sectV6Change(trained.progress, 10, {
          ...reference,
          action: 'train',
          methodId: branch.id,
        }).progress.methods[branch.id],
      ).toBe(2);
      expect(() =>
        sectV6Change(p, 10, {
          ...reference,
          action: 'train',
          methodId: branch.id,
        }),
      ).toThrow('分支');
      expect(
        compileCurrentSectCombatV6({
          progress: trained.progress,
          characterLevel: 10,
        }).ok,
      ).toBe(true);
    }
  });
  it('validates inactive drafts and allows empty selections and free switching', () => {
    const p = fresh(),
      path = definitions[0].paths[1];
    const layer = path.nodes.filter((n) => n.layer === 1);
    const save = (nodeIds: string[]) =>
      sectV6Change(p, 180, {
        ...reference,
        action: 'save',
        pathId: path.id,
        nodeIds,
      });
    expect(() => save([layer[0].id])).toThrow('尚未解锁');
    p.meridianDepth = 7;
    expect(() => save([layer[0].id, layer[1].id])).toThrow('每层');
    expect(() => save([layer[0].id, layer[0].id])).toThrow('每层');
    expect(() => save(['foreign'])).toThrow('不属于');
    const cleared = save([]);
    expect(Object.values(cleared.cost)).toEqual([0, 0, 0]);
    const activated = sectV6Change(cleared.progress, 180, {
      ...reference,
      action: 'activate',
      pathId: path.id,
    });
    expect(activated.progress.activePathId).toBe(path.id);
    expect(Object.values(activated.cost)).toEqual([0, 0, 0]);
    expect(
      compileCurrentSectCombatV6({
        progress: activated.progress,
        characterLevel: 180,
      }).ok,
    ).toBe(true);
  });
  it('maps every sect by method slot, retains shared depth and clears nodes', () => {
    for (const source of definitions)
      for (const target of definitions)
        for (const reverse of [false, true]) {
          const p = createEmptySectCombatProgressV6(
            source.id,
            source.paths[1].id,
            Object.fromEntries(
              source.methods.map((m) => [m.id, m.isPrimary ? 50 : 20 + m.slot]),
            ),
          );
          p.meridianDepth = 6;
          p.meridianLoadouts[0].nodeIds = [source.paths[0].nodes[0].id];
          const next = transferSectProgress(p, target.id, reverse);
          expect(next.meridianDepth).toBe(6);
          expect(next.activePathId).toBe(target.paths[reverse ? 0 : 1].id);
          expect(next.meridianLoadouts.every((l) => !l.nodeIds.length)).toBe(
            true,
          );
          for (const method of target.methods)
            expect(next.methods[method.id]).toBe(
              p.methods[source.methods.find((m) => m.slot === method.slot)!.id],
            );
          expect(
            compileCurrentSectCombatV6({ progress: next, characterLevel: 180 }).ok,
          ).toBe(true);
        }
  });
});
