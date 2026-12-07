import { WANQIAO_V6_DEFINITION as definition, WANQIAO_PATH_ID, WANQIAO_SKILL_ID } from '@daoyou/game-content/sects/wanqiao';
import type { CharacterCombatInput, SectPathDefV6 } from '@daoyou/game-domain/combat';
import { describe, expect, it } from 'vitest';
import { projectCharacterToCombatV6 } from '../combat/projection/project-character.js';
import { towerReferenceBuild } from '../tower/reference-fixtures.js';
import { createEmptySectCombatProgressV6 } from './build-state.js';
import { compileSectDefinitionV6 } from './compiler.js';

function input(): CharacterCombatInput {
  const player = towerReferenceBuild('wanqiao', '渡劫', '圆满');
  player.sect.methods = Object.fromEntries(definition.methods.map(method => [method.id, 180]));
  return { ...player, side: 0, slot: 0, resourcePolicy: 'full' };
}

function choose(input: CharacterCombatInput, path: SectPathDefV6, depth: number, slot = 1) {
  input.sect!.activePathId = path.id;
  input.sect!.meridianDepth = depth as 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
  input.sect!.meridianLoadouts.find(loadout => loadout.pathId === path.id)!.nodeIds =
    Array.from({ length: depth }, (_, i) => path.nodes.find(node => node.layer === i + 1 && !node.automatic && node.slot === (i === 6 ? 2 : slot))!.id);
}

function project(input: CharacterCombatInput) {
  const result = projectCharacterToCombatV6(input);
  expect(result.ok, JSON.stringify(result.diagnostics)).toBe(true);
  if (!result.ok) throw new Error('投影失败');
  return result;
}

describe('万窍山经脉组合与人物投影', () => {
  it('经脉三列路线可编译，且不泄漏另一道途终极技', () => {
    const covered = new Set<string>();
    for (const path of definition.paths) {
      for (const column of [1, 2, 3]) {
        const route = Array.from({ length: 7 }, (_, index) =>
          path.nodes.find((node) =>
            node.layer === index + 1 && node.slot === (index === 6 ? 2 : column),
          )!,
        );
        const progress = createEmptySectCombatProgressV6('wanqiao', path.id,
          Object.fromEntries(definition.methods.map(method => [method.id, 180])));
        progress.meridianDepth = 7;
        progress.meridianLoadouts.find(loadout => loadout.pathId === path.id)!.nodeIds = route.map(node => node.id);
        const result = compileSectDefinitionV6({ definition, progress, characterLevel: 180 });
        expect(result.ok, `${path.id}: ${route.map(node => node.id).join(',')} / ${JSON.stringify(result.ok ? [] : result.diagnostics)}`).toBe(true);
        if (!result.ok) continue;
        for (const node of [...route, ...path.nodes.filter(node => node.automatic)]) covered.add(node.id);
        const ownUltimate = path.id === WANQIAO_PATH_ID.Resonance ? WANQIAO_SKILL_ID.Resonate : WANQIAO_SKILL_ID.Coda;
        const otherUltimate = path.id === WANQIAO_PATH_ID.Resonance ? WANQIAO_SKILL_ID.Coda : WANQIAO_SKILL_ID.Resonate;
        expect(result.projection.activeSkillIds).toContain(ownUltimate);
        expect(result.projection.activeSkillIds).not.toContain(otherUltimate);
      }
    }
    expect(covered).toEqual(new Set(definition.paths.flatMap(
      (path) => path.nodes.map((node) => node.id),
    )));
  });

  it('澄心只放大长生阵纹贡献', () => {
    for (const pathIndex of [0, 1] as const) {
      const build = input();
      build.resourcePolicy = 'persistent';
      build.cultivator.condition!.resources = {
        hp: { current: 123 },
        mp: { current: 45 },
      };
      build.equipment.armor!.formationInscriptions = [
        { patternId: 'dao_inscription.changsheng', level: 2 },
        null,
      ];
      build.equipment.belt!.formationInscriptions = [
        { patternId: 'dao_inscription.changsheng', level: 1 },
        null,
      ];
      const path = definition.paths[pathIndex];
      choose(build, path, 4);
      const before = project(build);
      choose(build, path, 5);
      const after = project(build);
      expect(after.unit.combatFacts?.changshengMaxHp).toBe(120);
      expect(after.unit.attrs.maxHp! - before.unit.attrs.maxHp!).toBe(84);
      expect(after.unit.attrs.hp).toBe(123);
      expect(after.unit.attrs.mp).toBe(45);
      expect(build.cultivator.condition!.resources.hp!.current).toBe(123);
    }
  });
});
