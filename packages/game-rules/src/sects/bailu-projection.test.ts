import {
  BAILU_SKILL_ID,
  BAILU_V6_DEFINITION as definition,
} from '@daoyou/game-content/sects/bailu';
import { describe, expect, it } from 'vitest';
import { createEmptySectCombatProgressV6 } from './build-state.js';
import { compileSectDefinitionV6 } from './compiler.js';

describe('白鹿传承、人物投影与自动战斗接入', () => {
  it('三列连通路线覆盖全部节点，能力、补丁与末层自动奖励均进入编译结果', () => {
    const covered = new Set<string>();
    for (const path of definition.paths) {
      const fresh = () =>
        createEmptySectCombatProgressV6(
          'bailu',
          path.id,
          Object.fromEntries(
            definition.methods.map((method) => [method.id, 180]),
          ),
        );
      const base = compileSectDefinitionV6({
        definition,
        progress: fresh(),
        characterLevel: 180,
      });
      expect(base.ok).toBe(true);
      if (!base.ok) continue;
      const automatic = path.nodes.filter((node) => node.automatic);
      for (const column of [1, 2, 3]) {
        const route = Array.from({ length: 7 }, (_, index) =>
          path.nodes.find(
            (node) =>
              node.layer === index + 1 &&
              node.slot === (index === 6 ? 2 : column),
          )!,
        );
        const progress = fresh();
        progress.meridianDepth = 7;
        progress.meridianLoadouts.find(
          (loadout) => loadout.pathId === path.id,
        )!.nodeIds = route.map((node) => node.id);
        const compiled = compileSectDefinitionV6({
          definition,
          progress,
          characterLevel: 180,
        });
        expect(compiled.ok, `${path.id}/${column}`).toBe(true);
        if (!compiled.ok) continue;
        const projection = compiled.projection;
        for (const node of [...route, ...automatic]) {
          covered.add(node.id);
          expect(
            (node.passives?.length ?? 0) +
              (node.grantSkills?.length ?? 0) +
              (node.panel?.length ?? 0) +
              (node.patches?.length ?? 0),
            node.id,
          ).toBeGreaterThan(0);
          for (const passive of node.passives ?? [])
            expect(projection.passiveSkillIds).toContain(passive.definition.id);
          for (const skill of node.grantSkills ?? [])
            expect(projection.activeSkillIds).toContain(skill.definition.id);
          for (const panel of node.panel ?? [])
            expect(projection.panel).toContainEqual(panel);
          for (const patch of node.patches ?? []) {
            const actual = projection.skillOverrides.find(
              (skill) => skill.id === patch.skillId,
            );
            expect(actual, node.id).toBeDefined();
            if (patch.operation === 'setCooldownRounds')
              expect(actual!.cooldownRounds).toBe(patch.value);
          }
        }
        const attribute = path.id.endsWith('.edict') ? 'speed' : 'magicAtk';
        const total = (entries: typeof projection.panel) =>
          entries
            .filter((entry) => entry.attr === attribute && entry.mode === 'add')
            .reduce((sum, entry) => sum + entry.value, 0);
        expect(total(projection.panel) - total(base.projection.panel)).toBe(
          attribute === 'speed' ? 60 : 80,
        );
      }
    }
    expect([...covered].sort()).toEqual(
      definition.paths
        .flatMap((path) => path.nodes.map((node) => node.id))
        .sort(),
    );
  });

  it('技能分别在所属心法门槛解锁，切换流派不携带另一系专属主动', () => {
    for (const path of definition.paths) {
      for (const level of [1, 10, 20, 30, 40, 99, 100, 119, 120, 180]) {
        const progress = createEmptySectCombatProgressV6(
          'bailu',
          path.id,
          Object.fromEntries(
            definition.methods.map((method) => [method.id, level]),
          ),
        );
        const result = compileSectDefinitionV6({
          definition,
          progress,
          characterLevel: 180,
        });
        expect(
          result.ok,
          JSON.stringify(
            result.ok ? result.projection.diagnostics : result.diagnostics,
          ),
        ).toBe(true);
        if (!result.ok) continue;
        const active = result.projection.activeSkillIds;
        expect(active).toContain(BAILU_SKILL_ID.Poxie);
        expect(active).toContain(BAILU_SKILL_ID.Fuyuan);
        expect(active.includes(BAILU_SKILL_ID.Jinfa)).toBe(level >= 40);
        expect(active.includes(BAILU_SKILL_ID.Ningshen)).toBe(level >= 100);
        expect(active.includes(BAILU_SKILL_ID.Hushen)).toBe(level >= 120);
        expect(active.includes(BAILU_SKILL_ID.Pojia)).toBe(
          path.id.endsWith('.edict') && level >= 120,
        );
        expect(active.includes(BAILU_SKILL_ID.Dianming)).toBe(
          path.id.endsWith('.song'),
        );
        expect(active).not.toContain('bailu.passive.righteousness');
        expect(active).not.toContain(BAILU_SKILL_ID.Jinsheng);
        expect(active).not.toContain(BAILU_SKILL_ID.Shesheng);
      }
    }
  });
});
